# Paperless-AI

Paperless-AI helps you find things in your documents. Keep files in the built-in archive on your PC or connect to an existing Paperless-ngx library. You can review suggested titles, tags and dates, search the archive and follow a chat answer back to its source document.

## Getting started

Open the desktop app and create the first Paperless administrator account. Choose the built-in archive to try a sample document. To use Paperless-ngx, enter the address and access token for your own instance. Add a document with no sensitive information first. Review suggested changes before applying them. Automatic processing can write changes to the selected archive.

## Models and Web access

Open **Model settings** above the archive. Choose text generation for classification and chat, text embeddings for semantic search and document OCR for searchable scans. Enable **Make searchable PDFs** in the archive OCR settings to keep the original and its searchable copy. The Versions tab offers the PDF.

For browser access, leave the PC app open. Create a personal archive API key with MCP and the permissions your browser needs. Enter it in **Web access** on the desktop. The key stays in the desktop session. In Nimi Home, allow the relevant archive operations for the Web client. The Web companion searches the archive and opens cited documents. Public Web access requires Registry admission.

## Privacy and storage

Archive files, SQLite databases and the search index are kept on the PC. Paperless-ngx keeps its own originals. Imported packages and development sessions have separate Nimi profiles. Keep a backup of the archive and its configuration before changing profiles. External mail, WebDAV, sharing and workflows use the destinations you configure. Document text or page images can reach a model when you request analysis.

The desktop app reopens its saved local address so browser preferences and chat history stay available in the same development registration. The desktop archive directory contains the originals, generated PDFs, search index and account database. In the built-in archive settings you can choose a separate file storage location. Use the primary PC for uploads, workflows and library administration.

Paperless-AI is distributed under the MIT license. See the [upstream guides](https://github.com/clusterzx/paperless-ai/tree/main/docs/guide) for archive features and the [Nimi fork](https://github.com/nimiplatform/paperless-ai/issues) for help with this edition.
