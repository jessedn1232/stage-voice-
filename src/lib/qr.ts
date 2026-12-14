import QRCode from "qrcode";
import { listenerUrl } from "./share";

export function joinUrl(code: string): string {
  return listenerUrl(window.location.origin, code);
}

export function qrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: "H",
    margin: 2,
    width: 800,
    color: { dark: "#07130d", light: "#f3f1e6" },
  });
}
