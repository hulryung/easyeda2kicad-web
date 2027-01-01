# EasyEDA to KiCad Web

A web-based tool to convert EasyEDA/LCSC components to KiCad format with real-time 2D and 3D visualization.

🌐 **Live Demo**: [https://easyeda2kicad.polarlink.co](https://easyeda2kicad.polarlink.co)

## 📸 Screenshots

### Landing Page
![Landing Page](/public/landing-page.png)

### Component Viewer
![Component Viewer](/public/component-viewer.png)

## ✨ Features

- 🔍 **Part lookup** - Type an LCSC part number, or paste an LCSC or JLCPCB product link
- 📐 **Symbol** - Pin names, numbers, types and directions, and parts with several units
- 🎨 **Footprint** - Pads, slots, locating holes, silkscreen and courtyard
- 🎯 **3D model** - Shown in its own colors, and placed on the footprint
- 📦 **KiCad library (ZIP)** - The symbol, footprint and 3D model, already linked to each other
- 💾 **Single files** - `.kicad_sym`, `.kicad_mod`, `.step` and `.obj`

The files open in KiCad 6 and later.

## 🚀 Quick Start

Try these parts:
- **C2040** - RP2040 (LQFN-56)
- **C14877** - ATmega328P (TQFP-32)
- **C2765186** - USB Type-C connector
- **C7519** - USBLC6-2SC6 (SOT-23-6)

## 🛠️ Tech Stack

- **Framework**: Next.js 16 (App Router, Turbopack)
- **Language**: TypeScript
- **Styling**: Tailwind CSS
- **3D Rendering**: Three.js, React Three Fiber, React Three Drei
- **File Handling**: JSZip
- **Deployment**: Cloudflare Workers

## 📦 Installation

```bash
# Clone the repository
git clone https://github.com/hulryung/easyeda2kicad-web.git
cd easyeda2kicad-web

# Install dependencies
npm install

# Run development server
npm run dev
```

`npm run dev` serves the pages only. To run the whole site with its API at [http://localhost:8787](http://localhost:8787):

```bash
npm run build
npm start
```

Run the tests with `npm test`.

## 🎯 Use the ZIP file in KiCad

1. Unzip it in your project's folder. For your next parts, add their files to the same `easyeda2kicad` folder.
2. In Preferences → Manage Symbol Libraries, add the part's `.kicad_sym` file.
3. Once per project, in Preferences → Manage Footprint Libraries, add the `easyeda2kicad.pretty` folder and keep
   `easyeda2kicad` as its nickname.

```
your-project/
└── easyeda2kicad/
    ├── RP2040.kicad_sym
    ├── easyeda2kicad.pretty/     # footprints
    └── easyeda2kicad.3dshapes/   # 3D models
```

## 📁 Project Structure

```
easyeda2kicad-web/
├── app/            # Pages
├── components/     # Search box and viewers
├── lib/
│   ├── easyeda.ts  # Reads EasyEDA's data
│   ├── kicad.ts    # Writes KiCad symbols and footprints
│   ├── model3d.ts  # Reads OBJ, writes VRML, places the model
│   └── library.ts  # Names the files and links them
├── worker/         # Cloudflare Worker with the API
└── tests/          # Tests, with data of real parts
```

## 🔧 API Endpoints

- `GET /api/component/<LCSC number>` - EasyEDA's data for a part
- `GET /api/3dmodel/<uuid>?format=obj|step` - 3D model file
- `GET /api/preview/footprint/<LCSC number>` - The footprint as `.kicad_mod` text, without its 3D model

## 🙏 Acknowledgments

This project is based on [easyeda2kicad.py](https://github.com/uPesy/easyeda2kicad.py) by uPesy (AGPL-3.0). Parts of the
conversion code in `lib/` were ported from it to TypeScript and modified.

## ⚠️ Disclaimer

The accuracy of symbols and footprints converted by easyeda2kicad is not guaranteed. Always verify components before using in production PCB designs.

## 📄 License

Copyright (c) 2026 Daekeun Kang

[GNU Affero General Public License v3.0](LICENSE), the license of easyeda2kicad.py. If you run a modified version as a
web service, you must offer its source code to the users.

## 👤 Author

Created by [hulryung](https://github.com/hulryung)

- GitHub: [@hulryung](https://github.com/hulryung)
- X (Twitter): [@hulryung](https://x.com/hulryung)
- LinkedIn: [hulryung](https://linkedin.com/in/hulryung)

## 🤝 Contributing

Issues and Pull Requests are welcome!

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 🌟 Show Your Support

Give a ⭐️ if this project helped you!
