import QRCode from "qrcode";

export function joinUrl(code: string): string {
  return `${window.location.origin}/listen/${code}`;
}

export function qrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: "H",
    margin: 2,
    width: 800,
    color: { dark: "#07130d", light: "#f3f1e6" },
  });
}
