import SwiftUI
import UIKit

enum ImageTools {
    /// Downscale to 1600 px on the long side and re-encode as JPEG under 2 MB. Re-encoding also drops location data.
    nonisolated static func prepare(_ data: Data) async -> Draft? {
        guard let img = UIImage(data: data) else { return nil }
        let scale = min(1, 1600 / max(img.size.width * img.scale, img.size.height * img.scale))
        let size = CGSize(width: (img.size.width * img.scale * scale).rounded(), height: (img.size.height * img.scale * scale).rounded())
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let out = UIGraphicsImageRenderer(size: size, format: format).image { _ in img.draw(in: CGRect(origin: .zero, size: size)) }
        for quality in [0.82, 0.6, 0.4] {
            if let jpeg = out.jpegData(compressionQuality: quality), jpeg.count <= 2_000_000 {
                return Draft(kind: .photo, mime: "image/jpeg", data: jpeg)
            }
        }
        return nil
    }
}

struct CameraPicker: UIViewControllerRepresentable {
    let onPick: (Data) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let c = UIImagePickerController()
        c.sourceType = .camera
        c.delegate = context.coordinator
        return c
    }
    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let img = info[.originalImage] as? UIImage, let d = img.jpegData(compressionQuality: 0.9) { parent.onPick(d) }
            parent.dismiss()
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}
