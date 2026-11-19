import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { IpfsService } from './ipfs.service';

describe('IpfsService', () => {
  let service: IpfsService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [IpfsService]
    });
    service = TestBed.inject(IpfsService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should convert ipfs:// URI and raw CID to gateway URLs', () => {
    const cid = 'QmaNSqcSisXUZnCeF1awz3pVxh3fMj4J9fxYgtcw3gcFEi';
    expect(service.toGatewayUrl(`ipfs://${cid}`)).toContain(cid);
    expect(service.toGatewayUrl(cid)).toContain(cid);
    expect(service.toGatewayUrl('https://example.com/photo.jpg')).toBe('https://example.com/photo.jpg');
    expect(service.toGatewayUrl('data:image/png;base64,123')).toBe('data:image/png;base64,123');
    expect(service.toGatewayUrl('')).toBe('');
  });

  it('should report whether IPFS Pinata is configured', () => {
    expect(typeof service.isIpfsConfigured()).toBe('boolean');
  });

  it('should handle JSON upload fallback gracefully', async () => {
    const dummy = { name: 'Unit test metadata' };
    const result = await service.uploadJson(dummy, 'test.json');
    expect(result).toBeTruthy();
    expect(result.cid).toBeTruthy();
    expect(result.ipfsUri).toBeTruthy();
  });
});
