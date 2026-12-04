// macOS icon build. Use the sidebar vector and its CSS as the shared artwork.
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const icons = join(root, "src-tauri/icons");
const component = readFileSync(
  join(root, "src/components/playlist/ReadingSidebar.vue"),
  "utf8",
);
const mark = component.match(
  /<span class="sidebar-brand-mark">[\s\S]*?<\/span>/,
)?.[0];
const rules = component.match(/^\.sidebar-brand-mark(?: svg)? \{[^}]*\}/gm);
if (!mark || rules?.length !== 2) throw new Error("Missing sidebar artwork");

const temp = mkdtempSync(join(tmpdir(), "velo-icon-"));
const chrome =
  process.env.CHROME_BIN ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function render(name, inset, radius, scale = 1, opaque = false) {
  const html = join(temp, name + ".html");
  const png = join(temp, name + ".png");
  writeFileSync(
    html,
    `<!doctype html><style>
    ${rules.join("\n")}
    body { margin:0; overflow:hidden }
    .sidebar-brand-mark {
      display:block; position:absolute; left:${inset}px; top:${inset}px;
      transform-origin:top left; transform:scale(${(1024 - 2 * inset) / 38});
      border-radius:${radius}; box-shadow:none; overflow:hidden;
    }
    .sidebar-brand-mark svg { transform:scale(${scale}); }
  </style>${mark}`,
  );
  execFileSync(
    chrome,
    [
      "--headless",
      "--disable-background-networking",
      "--no-first-run",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--window-size=1024,1024",
      "--default-background-color=" + (opaque ? "ffffffff" : "00000000"),
      "--user-data-dir=" + join(temp, "browser"),
      "--screenshot=" + png,
      pathToFileURL(html).href,
    ],
    { stdio: "pipe" },
  );
  return png;
}

function resize(source, size, dest) {
  execFileSync("sips", ["-Z", String(size), source, "--out", dest]);
}

// ICO stores one PNG per display size. Keep 32 first for readers that use
// the first entry. A zero dimension in the directory represents 256 pixels.
function windowsIcon(source) {
  const sizes = [32, 16, 20, 24, 40, 48, 64, 96, 128, 256];
  const directory = Buffer.alloc(6 + sizes.length * 16);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(sizes.length, 4);
  let offset = directory.length;
  const frames = sizes.map((size, index) => {
    const path = join(temp, size + ".png");
    resize(source, size, path);
    const png = readFileSync(path);
    const pos = 6 + index * 16;
    directory[pos] = directory[pos + 1] = size % 256;
    directory.writeUInt16LE(1, pos + 4);
    directory.writeUInt16LE(32, pos + 6);
    directory.writeUInt32LE(png.length, pos + 8);
    directory.writeUInt32LE(offset, pos + 12);
    offset += png.length;
    return png;
  });
  writeFileSync(join(temp, "icon.ico"), Buffer.concat([directory, ...frames]));
}

function dockIcon() {
  // macOS adds highlights and a shadow. Extra paint outside the tile can
  // trigger a second system backplate.
  const master = render("dock", 100, "8.6px");
  const set = join(temp, "Velo.iconset");
  mkdirSync(set);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const name =
        "icon_" + size + "x" + size + (scale === 2 ? "@2x" : "") + ".png";
      resize(master, size * scale, join(set, name));
    }
  }
  execFileSync("iconutil", ["-c", "icns", set, "-o", join(temp, "icon.icns")]);
}

try {
  const outputs = [];
  if (!process.argv.includes("--keep-dock")) {
    dockIcon();
    outputs.push("icon.icns");
  }
  const desktop = render("desktop", 32, "9px");
  const mobile = render("mobile", 0, "0", 1, true);
  const round = render("round", 0, "50%");
  // Android launchers crop the adaptive layer to a smaller central viewport.
  const adaptive = render("adaptive", 0, "0", 0.62, true);
  windowsIcon(desktop);
  outputs.push("icon.ico");
  for (const name of readdirSync(icons, { recursive: true })) {
    if (!name.endsWith(".png")) continue;
    // Preserve the platform-specific dimensions and filenames in the project.
    const header = readFileSync(join(icons, name));
    const size = header.readUInt32BE(16);
    if (!size || size !== header.readUInt32BE(20))
      throw new Error("Invalid icon size: " + name);
    let source = desktop;
    if (name.startsWith("ios/")) source = mobile;
    if (name.endsWith("_round.png")) source = round;
    if (name.endsWith("_foreground.png")) source = adaptive;
    const dest = join(temp, name);
    mkdirSync(dirname(dest), { recursive: true });
    resize(source, size, dest);
    outputs.push(name);
  }
  for (const name of outputs) copyFileSync(join(temp, name), join(icons, name));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
