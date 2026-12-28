import { createHash } from "node:crypto";

/** Everything the browser sends to Cloudinary, plus the signature that proves the API allowed it. */
export interface UploadSignature {
  uploadUrl: string;
  cloudName: string;
  apiKey: string;
  timestamp: number;
  folder: string;
  allowedFormats: string;
  signature: string;
}

export interface UploadSigner {
  sign(): UploadSignature;
}

export const UPLOAD_FOLDER = "nevora/products";
export const ALLOWED_FORMATS = "jpg,jpeg,png,webp";

/** Cloudinary's rule: parameters sorted by name, joined as `a=1&b=2`, the API secret appended, then SHA-1 in hex. */
export function signCloudinaryParams(params: Record<string, string | number>, apiSecret: string): string {
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return createHash("sha1").update(toSign + apiSecret).digest("hex");
}

/**
 * Signed uploads: the browser sends the file straight to Cloudinary (it never goes through this server),
 * but only with a signature we issue, for our folder and for image formats only. The secret stays here.
 */
export class CloudinarySigner implements UploadSigner {
  constructor(
    private readonly config: { cloudName: string; apiKey: string; apiSecret: string },
    private readonly now: () => Date = () => new Date(),
  ) {}

  sign(): UploadSignature {
    const timestamp = Math.floor(this.now().getTime() / 1000);
    const params = { allowed_formats: ALLOWED_FORMATS, folder: UPLOAD_FOLDER, timestamp };
    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${this.config.cloudName}/image/upload`,
      cloudName: this.config.cloudName,
      apiKey: this.config.apiKey,
      timestamp,
      folder: UPLOAD_FOLDER,
      allowedFormats: ALLOWED_FORMATS,
      signature: signCloudinaryParams(params, this.config.apiSecret),
    };
  }
}
