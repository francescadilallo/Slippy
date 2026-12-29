import Capacitor
import Vision
import VisionKit

final class SlippyViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ReceiptScannerPlugin())
        bridge?.registerPluginInstance(NativeTabsPlugin())
    }

    #if DEBUG
    // Prova automatica nel simulatore: esegue lo script di SLIPPY_JS e stampa il risultato
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard let script = ProcessInfo.processInfo.environment["SLIPPY_JS"] else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [weak self] in
            self?.webView?.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
                switch result {
                case .success(let value): print("SLIPPY_RESULT \(value)")
                case .failure(let error): print("SLIPPY_RESULT errore \(error)")
                }
                fflush(stdout)
            }
        }
    }
    #endif
}

/// Barra dei tab di iOS sopra la pagina. La pagina la nasconde quando apre una schermata a tutto schermo.
@objc(NativeTabsPlugin)
public final class NativeTabsPlugin: CAPPlugin, CAPBridgedPlugin, UITabBarDelegate {
    public let identifier = "NativeTabsPlugin"
    public let jsName = "NativeTabs"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setup", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "select", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setHidden", returnType: CAPPluginReturnPromise)
    ]
    private static let height: CGFloat = 49
    private static let symbols = [["chart.bar.fill"], ["receipt", "doc.text"], ["gearshape.fill"]]
    private var bar: UITabBar?

    @objc func setup(_ call: CAPPluginCall) {
        let titles = call.getArray("titles", String.self) ?? []
        let selected = call.getInt("selected") ?? 0
        DispatchQueue.main.async {
            guard titles.count == Self.symbols.count, let host = self.bridge?.viewController?.view else {
                return call.reject("unavailable")
            }
            let bar = self.bar ?? self.makeBar(in: host)
            self.bar = bar
            bar.items = titles.enumerated().map { index, title in
                let image = Self.symbols[index].lazy.compactMap { UIImage(systemName: $0) }.first
                return UITabBarItem(title: title, image: image, tag: index)
            }
            if titles.indices.contains(selected) { bar.selectedItem = bar.items?[selected] }
            call.resolve(["height": Double(Self.height)])
        }
    }

    @objc func select(_ call: CAPPluginCall) {
        let index = call.getInt("index") ?? 0
        DispatchQueue.main.async {
            if let items = self.bar?.items, items.indices.contains(index) { self.bar?.selectedItem = items[index] }
            call.resolve()
        }
    }

    @objc func setHidden(_ call: CAPPluginCall) {
        let hidden = call.getBool("hidden") ?? false
        DispatchQueue.main.async {
            UIView.animate(withDuration: 0.18, delay: 0, options: .beginFromCurrentState, animations: {
                self.bar?.alpha = hidden ? 0 : 1
            }, completion: nil)
            call.resolve()
        }
    }

    public func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        bridge?.webView?.evaluateJavaScript("nativeTabTapped(\(item.tag))", completionHandler: nil)
    }

    private func makeBar(in host: UIView) -> UITabBar {
        let bar = UITabBar()
        bar.delegate = self
        bar.alpha = 0 // la mostra la pagina quando è pronta
        bar.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(bar)
        NSLayoutConstraint.activate([
            bar.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: host.trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: host.bottomAnchor),
            bar.topAnchor.constraint(equalTo: host.safeAreaLayoutGuide.bottomAnchor, constant: -Self.height)
        ])
        return bar
    }
}

/// Legge gli scontrini sul telefono: scanner di documenti di iOS e riconoscimento del testo.
@objc(ReceiptScannerPlugin)
public final class ReceiptScannerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ReceiptScannerPlugin"
    public let jsName = "ReceiptScanner"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "recognize", returnType: CAPPluginReturnPromise)
    ]
    private var pendingCall: CAPPluginCall?

    @objc func scan(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard VNDocumentCameraViewController.isSupported else { return call.reject("unsupported") }
            guard self.pendingCall == nil else { return call.reject("busy") }
            self.pendingCall = call
            let camera = VNDocumentCameraViewController()
            camera.delegate = self
            self.bridge?.viewController?.present(camera, animated: true)
        }
    }

    @objc func recognize(_ call: CAPPluginCall) {
        guard let base64 = call.getString("dataUrl")?.components(separatedBy: ",").last,
              let data = Data(base64Encoded: base64), let image = UIImage(data: data) else {
            return call.reject("invalid image")
        }
        read([image], includeImage: false, call: call)
    }

    private func finish(_ controller: UIViewController, _ action: @escaping (CAPPluginCall) -> Void) {
        let call = pendingCall
        pendingCall = nil
        controller.dismiss(animated: true) { if let call = call { action(call) } }
    }

    private func read(_ pages: [UIImage], includeImage: Bool, call: CAPPluginCall) {
        DispatchQueue.global(qos: .userInitiated).async {
            var lines: [[String: Any]] = []
            do {
                for (index, page) in pages.enumerated() {
                    lines += try Self.lines(in: page, page: index)
                }
            } catch {
                // con la foto dello scanner si prosegue: i campi si compilano a mano
                if !includeImage { return call.reject(error.localizedDescription) }
            }
            var result: [String: Any] = ["lines": lines]
            if includeImage, let jpeg = Self.joined(pages)?.jpegData(compressionQuality: 0.85) {
                result["dataUrl"] = "data:image/jpeg;base64," + jpeg.base64EncodedString()
            }
            call.resolve(result)
        }
    }

    /// Righe di testo con posizione da 0 a 1, dall'alto a sinistra; le pagine successive proseguono in basso.
    private static func lines(in image: UIImage, page: Int) throws -> [[String: Any]] {
        guard let cgImage = upright(image).cgImage else { return [] }
        // Vision rimpicciolisce le immagini: di uno scontrino lungo perderebbe metà delle righe, quindi si legge a pezzi
        let width = cgImage.width, height = cgImage.height, tile = width * 3 / 2, overlap = width / 4
        guard height > width * 2 else { return try read(cgImage, top: 0, fullHeight: height, page: page) }
        var lines: [[String: Any]] = []
        var top = 0
        while true {
            let bottom = min(top + tile, height)
            if let piece = cgImage.cropping(to: CGRect(x: 0, y: top, width: width, height: bottom - top)) {
                for line in try read(piece, top: top, fullHeight: height, page: page) where !repeated(line, in: lines) {
                    lines.append(line)
                }
            }
            if bottom == height { return lines }
            top = bottom - overlap
        }
    }

    /// La stessa riga letta in due pezzi vicini.
    private static func repeated(_ line: [String: Any], in lines: [[String: Any]]) -> Bool {
        func box(_ line: [String: Any]) -> (x: Double, w: Double, mid: Double, h: Double) {
            let h = line["h"] as? Double ?? 0
            return (line["x"] as? Double ?? 0, line["w"] as? Double ?? 0, (line["y"] as? Double ?? 0) + h / 2, h)
        }
        let a = box(line)
        return lines.suffix(80).contains {
            let b = box($0)
            return abs(a.mid - b.mid) < min(a.h, b.h) * 0.6 && min(a.x + a.w, b.x + b.w) - max(a.x, b.x) > min(a.w, b.w) * 0.5
        }
    }

    /// Uno scontrino lungo può essere fotografato in più pagine: la foto salvata le contiene tutte, una sotto l'altra.
    private static func joined(_ pages: [UIImage]) -> UIImage? {
        guard pages.count > 1 else { return pages.first }
        let width = min(1200, pages.map { $0.size.width }.max() ?? 1200)
        let heights = pages.map { $0.size.height * width / max($0.size.width, 1) }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: CGSize(width: width, height: heights.reduce(0, +)), format: format).image { _ in
            var y: CGFloat = 0
            for (page, height) in zip(pages, heights) {
                page.draw(in: CGRect(x: 0, y: y, width: width, height: height))
                y += height
            }
        }
    }

    private static func upright(_ image: UIImage) -> UIImage {
        guard image.imageOrientation != .up else { return image }
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: image.size)) }
    }

    /// Legge un pezzo che inizia a `top`; posizioni e altezze sono riferite all'immagine intera.
    private static func read(_ cgImage: CGImage, top: Int, fullHeight: Int, page: Int) throws -> [[String: Any]] {
        let scale = Double(cgImage.height) / Double(fullHeight), start = Double(top) / Double(fullHeight)
        let isFirst = top == 0, isLast = top + cgImage.height >= fullHeight
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["it-IT", "en-US"]
        request.usesLanguageCorrection = false // "corregge" anche cifre e nomi dei negozi
        try VNImageRequestHandler(cgImage: cgImage, options: [:]).perform([request])
        let observations = (request.results as? [VNRecognizedTextObservation]) ?? []
        return observations.compactMap { observation -> [String: Any]? in
            guard let text = observation.topCandidates(1).first?.string else { return nil }
            let box = observation.boundingBox
            // riga tagliata dal bordo del pezzo: è intera in quello accanto
            if (!isFirst && box.maxY > 0.995) || (!isLast && box.minY < 0.005) { return nil }
            // pendenza della riga: serve a raddrizzare le foto storte
            let run = observation.topRight.x - observation.topLeft.x
            let slope = run > 0.001 ? Double((observation.topLeft.y - observation.topRight.y) / run) : 0
            // altezza vera del testo: quella del riquadro cresce con l'inclinazione
            let height = min(Double(box.height), abs(Double(observation.topLeft.y - observation.bottomLeft.y)))
            return ["text": text, "x": Double(box.minX), "y": start + (Double(1 - box.midY) - height / 2) * scale + Double(page),
                    "w": Double(box.width), "h": height * scale, "slope": slope * scale, "page": page]
        }
    }
}

extension ReceiptScannerPlugin: VNDocumentCameraViewControllerDelegate {
    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
        let pages = (0..<scan.pageCount).map { scan.imageOfPage(at: $0) }
        finish(controller) { self.read(pages, includeImage: true, call: $0) }
    }

    public func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        finish(controller) { $0.reject("cancelled") }
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
        finish(controller) { $0.reject(error.localizedDescription) }
    }
}
