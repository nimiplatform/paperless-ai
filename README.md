# 📄 Paperless-AI

[![GitHub commit activity](https://img.shields.io/github/commit-activity/t/clusterzx/paperless-ai)](https://github.com/clusterzx/paperless-ai/commits/main)
[![Docker Pulls](https://img.shields.io/docker/pulls/clusterzx/paperless-ai)](https://hub.docker.com/r/clusterzx/paperless-ai)
[![GitHub Stars](https://img.shields.io/github/stars/clusterzx)](https://github.com/clusterzx)
[![License](https://img.shields.io/github/license/clusterzx/paperless-ai?cacheSeconds=1)](LICENSE)

**Paperless-AI** analyzes your documents and fills in title, tags, correspondent, document type, date and custom fields – and lets you **ask questions about your whole archive** in natural language, with answers that cite their sources. It works as an extension of [Paperless-ngx](https://github.com/paperless-ngx/paperless-ngx) (2.x and 3.x) or **on its own** with the built-in archive.

In the Nimi edition, select text, embedding and OCR routes in **Model settings**. The archive retains its own accounts and library permissions.

> 💡 “When did I sign my rental agreement?” · “What was the amount of the last electricity bill?” · “Which documents mention my health insurance?”

![Dashboard](docs/screenshots/dashboard.png)

## Nimi development

This fork starts from [Clusterzx's Paperless-AI 4.8.2](https://github.com/clusterzx/paperless-ai/commit/71256cb1e19151b34855c8f8db896ee802714c39). Use `pnpm dev` with a signed-in Nimi Home in developer mode. If a development registration already owns your archive, list the current selectors with `pnpm dev -- --list-registrations` and reopen it with `pnpm dev -- --resume <selector>`. The built-in archive and an external Paperless-ngx instance can be tested in separate registrations. Each registration reuses its own SQLite databases, original documents, archive account and loopback browser origin. The Paperless-ngx token is stored in the local archive configuration.

### Desktop development baseline

Clusterzx v4.8.4 (`7442c9184b`) is merged into the Nimi branch. The current workspace lock selects App Tools 0.16.0-rc.36, SDK 0.24.0-rc.19, Kit and its Windows native package 0.24.0-rc.31, and Nimi Coding 0.7.1. Install from the frozen lock for desktop development.

The current Windows Electron run used the existing archive registration. RTP-4 answered an invoice question with its source citation, and reopening the same registration restored the conversation. Nimi document OCR reread a scanned invoice and preserved its equally scored text. Vision OCR read the amount and date on the printed A4 sample with Gemini 3.1 Flash Lite. The original RTP-4 selection was restored. The external Paperless-ngx service was offline during this run.

### Same-machine Web development

From this checkout, use the default Web entry with the source Home already running. Keep the desktop archive open and grant only Search documents, Read a document and Ask the archive to the Web development registration. The Web connection control handles retries and sign-out, and the Model settings panel uses the shared Nimi model configuration.

This Windows run confirmed cancel and sign-in, primary-PC WebRTC, a cited answer from the built-in sample archive, opening its source text, refresh, retained drafts during browser page suspension, sign-out and sign-in without restarting the CLI, and a Home Stop followed by a restart at the same origin. Home Stop ended the Web session and a new sign-in restored the explicitly retained answer. The original sample archive and its account remain on the primary PC. This run did not exercise a live Paperless-ngx server or hosted deployment.

### Prior desktop acceptance with the Paperless-specific package build

On Windows x64, `4.8.3-nimi.1` was tested with Node 24.22.3, pnpm 10.34.7, Vite 8.3.8, Electron 45.4.1, App Tools 0.16.0-rc.36 and Nimi Coding 0.7.1. The frozen development lock uses complete package archives in `.nimi/local/packages`. The SDK is 0.24.0-rc.18.paperless.b2fe93573. Kit and its Windows native package are 0.24.0-rc.31.paperless.b2fe93573. The source Home supplies its matching supervised development carrier. The Runtime includes the directed OCR result, CPU profile verification and protected document Job projection from Nimi commits `b2fe93573`, `066cb208e` and `d6a7301c7`.

The real desktop journeys covered importing text and a tilted scan, reviewing classification, asking about one document, hybrid search with citations, opening a saved conversation after restarting the same registration and downloading a searchable PDF. A disposable Paperless-ngx 3.5.1 instance also exercised upload, preview before save, metadata writeback, history undo and a manual tagging workflow. Its parser retained the invoice amount and payment date from the exported OCR layer.

`pnpm run check` runs the server, renderer and Electron type checks, lint and the App Tools test entry. The optional integration tests used Poppler's `pdftotext`, `PAI_AZURE_SDK_PYTHON` pointing to Python with the Document Intelligence client installed, and `PAI_OFFICE_TEST=1` with `PAI_OFFICE_TARBALL` pointing to the pinned LibreOffice WASM package. Real model results above were observed in the supervised App. Installation and Hosted Web acceptance are a separate stage.

The upstream project's features are described below.

## 🚀 Features

- **Automatic processing** – metadata for new documents on a schedule or instantly via a Paperless-ngx workflow; trigger and exclude tags; restrict the AI to existing tags, correspondents and types; [prompt rules](docs/guide/prompt-rules.md) per kind of document
- **[Ask your archive](docs/guide/ask-your-archive.md)** – questions in plain language, hybrid keyword and vector search, answers with sources
- **[OCR](docs/guide/ocr.md)** – reads scans and photos locally with PaddleOCR (CPU or NVIDIA GPU) before the analysis; optionally lays the text into the PDF (searchable PDF)
- **[Built-in archive](docs/guide/built-in-archive.md)** – run without Paperless-ngx: [upload, watch folders, e-mail, WebDAV, phone](docs/guide/intake.md); PDFs, images, text files, e-mails and – with LibreOffice built in, no extra service – [Office documents](docs/guide/built-in-archive.md#office-documents); versions, trash, libraries with roles; move over from Paperless-ngx with the same document ids; the [mobile apps made for Paperless-ngx](docs/guide/mobile-apps.md) work with it
- **[AI agents (MCP)](docs/guide/mcp.md)** – an MCP server for Claude, Hermes, OpenCode and other agents: search, read, ask, change and add documents, with fine-grained permissions, libraries and rate limits per API key
- **[Search and metadata](docs/guide/search-and-metadata.md)** – search syntax (`tag:steuer from:adac created:2024`), find and merge duplicate tags and correspondents
- **Workflows** – when something happens and the document matches, do something (tags, fields, e-mail, webhooks …), with test runs and undo
- **[Calendar](docs/guide/calendar.md)** – appointments and deadlines from your documents as an iCal subscription
- **Tools** – chat with every document, manual review, prompt playground and library, history with undo, live logs; two-factor authentication and [single sign-on](docs/guide/single-sign-on.md)

| Ask your archive | Manual review |
| --- | --- |
| ![Ask your archive](docs/screenshots/ask.png) | ![Manual review](docs/screenshots/review.png) |

## Upstream Docker edition

The following instructions describe the original Clusterzx image. For the Nimi edition, use the desktop or Web commands above.

```yaml
# docker-compose.yml
services:
  paperless-ai:
    image: clusterzx/paperless-ai:latest
    container_name: paperless-ai
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      - TZ=Europe/Berlin # your time zone: schedules, dates, logs
      # - TRUST_PROXY=1  # behind a reverse proxy (Traefik, Caddy, nginx, Coolify …)
    volumes:
      - paperless-ai_data:/app/data
      # Built-in archive: a folder for your scanner – set /scans as the watch folder in Settings → Archive
      - ./scans:/scans
    extra_hosts:
      - "host.docker.internal:host-gateway" # to reach Ollama on the Docker host

volumes:
  paperless-ai_data:
```

```bash
docker compose up -d
```

Open `http://<your-server>:3000` – the setup wizard asks for your account, the archive (Paperless-ngx or built-in), the AI provider and the processing options.

> [!IMPORTANT]
> Complete the setup before the instance is reachable from other networks, and keep Paperless-AI in your local network or behind a VPN or an authenticating reverse proxy.

More: [Installation](docs/guide/installation.md) (NVIDIA image, Paperless-ngx API user, instant processing, reverse proxy) · [Upgrading from 3.x](docs/guide/upgrading.md#upgrading-from-3x) · [Configuration](docs/guide/configuration.md)

## 📚 Documentation

All guides: **[docs/guide](docs/guide/README.md)** – installation, configuration, built-in archive, getting documents in, mobile apps, AI agents (MCP), search, prompt rules, OCR, Ask your archive, calendar, single sign-on, local models, certificates, API and development. Release notes: [GitHub Releases](https://github.com/clusterzx/paperless-ai/releases).

## 🆘 Support & Community

- [Issues](https://github.com/clusterzx/paperless-ai/issues)
- [Discord](https://discord.gg/AvNekAfK38)
- Contributing: pull requests are welcome – see [Development](docs/guide/development.md)

## 📄 License

MIT – see [LICENSE](LICENSE).

**AI-assisted development** – Paperless-AI is a hobby project, and large parts of the v4 code are written with the help of AI coding tools. The code is covered by automated tests, but AI-assisted code can still contain bugs or security issues that are easy to miss. Please report security problems privately as described in [SECURITY.md](SECURITY.md).

**No warranty** – this software is provided "as is", without warranty of any kind (see [LICENSE](LICENSE)). Don't expose it to the internet without additional protection, such as a VPN or an authenticating reverse proxy.

## 🙏 Support Development

[![Patreon](https://img.shields.io/badge/Patreon-F96854?style=for-the-badge&logo=patreon&logoColor=white)](https://www.patreon.com/c/clusterzx)
[![PayPal](https://img.shields.io/badge/PayPal-00457C?style=for-the-badge&logo=paypal&logoColor=white)](https://www.paypal.com/paypalme/bech0r)
[![BuyMeACoffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/clusterzx)
[![Ko-Fi](https://img.shields.io/badge/Ko--fi-F16061?style=for-the-badge&logo=ko-fi&logoColor=white)](https://ko-fi.com/clusterzx)
