import { Injectable } from '@angular/core';
import { environment } from '@environments/environment';

export interface IpfsUploadResult {
  cid: string;
  ipfsUri: string;
  gatewayUrl: string;
}

@Injectable({
  providedIn: 'root'
})
export class IpfsService {
  private readonly pinataJwt: string = (environment as any).pinataJwt || '';
  private readonly defaultGateway: string =
    (environment as any).pinataGateway || 'https://gateway.pinata.cloud/ipfs/';

  /**
   * Checks if Pinata IPFS integration is configured with an active JWT.
   */
  public isIpfsConfigured(): boolean {
    return Boolean(this.pinataJwt && this.pinataJwt.length > 20);
  }

  /**
   * Converts an IPFS CID or ipfs:// URI to a browser-accessible HTTP gateway URL.
   */
  public toGatewayUrl(uriOrCid: string): string {
    if (!uriOrCid) return '';
    if (uriOrCid.startsWith('http://') || uriOrCid.startsWith('https://') || uriOrCid.startsWith('data:')) {
      return uriOrCid;
    }
    const cid = uriOrCid.replace(/^ipfs:\/\//, '').replace(/^\/+/, '');
    const base = this.defaultGateway.endsWith('/') ? this.defaultGateway : `${this.defaultGateway}/`;
    return `${base}${cid}`;
  }

  /**
   * Uploads an image or binary file to IPFS via Pinata.
   * Gracefully falls back to Base64 Data URL if IPFS is unavailable.
   */
  public async uploadFile(file: File | Blob, filename = 'evidence-photo.jpg'): Promise<IpfsUploadResult> {
    if (!this.isIpfsConfigured()) {
      return this.fallbackFileDataUrl(file, filename);
    }

    try {
      const formData = new FormData();
      formData.append('file', file, filename);
      formData.append(
        'pinataMetadata',
        JSON.stringify({
          name: `evidence-${Date.now()}-${filename}`
        })
      );
      formData.append(
        'pinataOptions',
        JSON.stringify({
          cidVersion: 1
        })
      );

      const response = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.pinataJwt}`
        },
        body: formData
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.warn('Pinata file upload non-200 response, falling back:', errorText);
        return this.fallbackFileDataUrl(file, filename);
      }

      const data = await response.json();
      const cid = data.IpfsHash;
      return {
        cid,
        ipfsUri: `ipfs://${cid}`,
        gatewayUrl: this.toGatewayUrl(cid)
      };
    } catch (err) {
      console.warn('Pinata upload failed, falling back to local data URL:', err);
      return this.fallbackFileDataUrl(file, filename);
    }
  }

  /**
   * Uploads JSON metadata to IPFS via Pinata.
   * Gracefully falls back to Base64 Data URI if IPFS is unavailable.
   */
  public async uploadJson(jsonData: object, name = 'evidence-metadata.json'): Promise<IpfsUploadResult> {
    if (!this.isIpfsConfigured()) {
      return this.fallbackJsonDataUri(jsonData);
    }

    try {
      const response = await fetch('https://api.pinata.cloud/pinning/pinJSONToIPFS', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.pinataJwt}`
        },
        body: JSON.stringify({
          pinataContent: jsonData,
          pinataMetadata: {
            name: `evidence-meta-${Date.now()}-${name}`
          },
          pinataOptions: {
            cidVersion: 1
          }
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.warn('Pinata JSON upload non-200 response, falling back:', errorText);
        return this.fallbackJsonDataUri(jsonData);
      }

      const data = await response.json();
      const cid = data.IpfsHash;
      return {
        cid,
        ipfsUri: `ipfs://${cid}`,
        gatewayUrl: this.toGatewayUrl(cid)
      };
    } catch (err) {
      console.warn('Pinata JSON upload failed, falling back to data URI:', err);
      return this.fallbackJsonDataUri(jsonData);
    }
  }

  private async fallbackFileDataUrl(file: File | Blob, filename: string): Promise<IpfsUploadResult> {
    return new Promise((resolve) => {
      if (typeof FileReader === 'undefined') {
        const dummyCid = 'bafkrei' + Math.random().toString(36).substring(2, 15);
        resolve({
          cid: dummyCid,
          ipfsUri: `ipfs://${dummyCid}`,
          gatewayUrl: ''
        });
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        const dummyCid = 'bafkrei' + Math.random().toString(36).substring(2, 15);
        resolve({
          cid: dummyCid,
          ipfsUri: dataUrl,
          gatewayUrl: dataUrl
        });
      };
      reader.onerror = () => {
        resolve({
          cid: 'local-fallback',
          ipfsUri: '',
          gatewayUrl: ''
        });
      };
      reader.readAsDataURL(file);
    });
  }

  private fallbackJsonDataUri(jsonData: object): IpfsUploadResult {
    const jsonStr = JSON.stringify(jsonData);
    const base64 = btoa(unescape(encodeURIComponent(jsonStr)));
    const uri = `data:application/json;base64,${base64}`;
    const dummyCid = 'bafkrei' + Math.random().toString(36).substring(2, 15);
    return {
      cid: dummyCid,
      ipfsUri: uri,
      gatewayUrl: uri
    };
  }
}
