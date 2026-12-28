import Capacitor
import Vision
import VisionKit

final class SlippyViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ReceiptScannerPlugin())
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
            if includeImage, let jpeg = pages.first?.jpegData(compressionQuality: 0.85) {
                result["dataUrl"] = "data:image/jpeg;base64," + jpeg.base64EncodedString()
            }
            call.resolve(result)
        }
    }

    /// Righe di testo con posizione da 0 a 1, dall'alto a sinistra; le pagine successive proseguono in basso.
    private static func lines(in image: UIImage, page: Int) throws -> [[String: Any]] {
        guard let cgImage = image.cgImage else { return [] }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["it-IT", "en-US"]
        request.usesLanguageCorrection = false // "corregge" anche cifre e nomi dei negozi
        try VNImageRequestHandler(cgImage: cgImage, orientation: orientation(of: image), options: [:]).perform([request])
        let observations = (request.results as? [VNRecognizedTextObservation]) ?? []
        return observations.compactMap { observation -> [String: Any]? in
            guard let text = observation.topCandidates(1).first?.string else { return nil }
            let box = observation.boundingBox
            // pendenza della riga: serve a raddrizzare le foto storte
            let run = observation.topRight.x - observation.topLeft.x
            let slope = run > 0.001 ? Double((observation.topLeft.y - observation.topRight.y) / run) : 0
            // altezza vera del testo: quella del riquadro cresce con l'inclinazione
            let height = min(Double(box.height), abs(Double(observation.topLeft.y - observation.bottomLeft.y)))
            return ["text": text, "x": Double(box.minX), "y": Double(1 - box.midY) - height / 2 + Double(page),
                    "w": Double(box.width), "h": height, "slope": slope, "page": page]
        }
    }

    private static func orientation(of image: UIImage) -> CGImagePropertyOrientation {
        switch image.imageOrientation {
        case .up: return .up
        case .down: return .down
        case .left: return .left
        case .right: return .right
        case .upMirrored: return .upMirrored
        case .downMirrored: return .downMirrored
        case .leftMirrored: return .leftMirrored
        case .rightMirrored: return .rightMirrored
        @unknown default: return .up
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
