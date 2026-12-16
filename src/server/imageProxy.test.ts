import assert from "node:assert/strict";
import test from "node:test";
import { validateProxyTargetUrl } from "./imageProxy";

test("validateProxyTargetUrl allows verified anime image CDNs", () => {
  const validUrls = [
    "https://s4.anilist.co/file/anilistcdn/character/large/b422-XTaiTuvRohsV.png",
    "https://cdn.myanimelist.net/images/characters/14/443699.jpg",
    "https://cdn.donmai.us/sample/aa/bb/sample-12345.jpg",
    "https://safebooru.donmai.us/data/original.png",
  ];

  for (const u of validUrls) {
    const res = validateProxyTargetUrl(u);
    assert.equal(res.ok, true, `Expected valid CDN URL to pass: ${u}`);
  }
});

test("validateProxyTargetUrl blocks SSRF, loopback, metadata, non-http, and untrusted hosts", () => {
  const blockedUrls = [
    "http://127.0.0.1:3000/secret.png",
    "http://localhost/admin",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/test.png",
    "http://10.0.0.5/internal.png",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "https://evil.example.com/spoof.png",
    "https://user:pass@cdn.myanimelist.net/img.jpg",
    "https://myanimelist.net.evil.com/img.jpg",
    "https://cdn.myanimelist.net:8443/img.jpg",
  ];

  for (const u of blockedUrls) {
    const res = validateProxyTargetUrl(u);
    assert.equal(res.ok, false, `Expected unsafe URL to be blocked: ${u}`);
  }
});
