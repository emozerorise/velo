import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (path) => readFileSync("src-tauri/" + path);

it("uses the same multi-size icon for Windows, installation and removal", () => {
  const base = JSON.parse(read("tauri.conf.json").toString());
  const windows = JSON.parse(read("tauri.windows.conf.json").toString());
  const icon = "icons/icon.ico";
  expect(base.bundle.icon).toContain(icon);
  expect(windows.bundle.windows.nsis).toMatchObject({
    installerIcon: icon,
    uninstallerIcon: icon,
  });

  const ico = read(icon);
  expect(ico.readUInt32LE(0)).toBe(0x10000);
  const sizes = [];
  for (let i = 0; i < ico.readUInt16LE(4); i++) {
    const entry = 6 + i * 16;
    const size = ico[entry] || 256;
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    const png = ico.subarray(offset, offset + length);
    expect(png.length).toBe(length);
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(ico[entry + 1] || 256).toBe(size);
    expect(png.readUInt32BE(16)).toBe(size);
    expect(png.readUInt32BE(20)).toBe(size);
    expect(png[25]).toBe(6);
    if ([32, 64, 128, 256].includes(size)) {
      const file = size === 256 ? "128x128@2x" : size + "x" + size;
      expect(png.equals(read("icons/" + file + ".png"))).toBe(true);
    }
    sizes.push(size);
  }
  expect(sizes.sort((a, b) => a - b)).toEqual([
    16, 20, 24, 32, 40, 48, 64, 96, 128, 256,
  ]);
});
