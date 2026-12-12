# Paperless-AI

Paperless-AI helps you find things in your documents. Keep files in the built-in archive on your PC or connect to an existing Paperless-ngx library. You can review suggested titles, tags and dates, search the archive and follow a chat answer back to its source document.

## Getting started

Open the desktop app and create the first Paperless administrator account. Choose the built-in archive to try a sample document. To use Paperless-ngx, enter the address and access token for your own instance. Add a document with no sensitive information first. Review suggested changes before applying them. Automatic processing can write changes to the selected archive.

## Models and Web access

Use the Nimi button at the edge of the window. Choose text generation for classification and chat, text embeddings for semantic search and document OCR for searchable scans. Enable **Make searchable PDFs** in the archive OCR settings to keep the original and its searchable copy. The Versions tab offers the PDF.

Prompt rules and workflows use the same text model as classification and chat. Review and save any suspended workflow that used a separate model. Previously saved prompt ratings keep the name of the model you tested.

For browser access, leave the PC app open. Create a personal archive API key with MCP and the permissions your browser needs. Enter it in **Web access** on the desktop. The key stays in the desktop session. In Nimi Home, allow the relevant archive operations for the Web client. In the browser you can search, ask questions and open cited documents. Choose **More results** to continue a search or **Read more** to continue a long document. You can keep one answer on the primary PC for up to 15 minutes, or clear it immediately. It reopens only while you can still read the cited documents.

## Privacy and storage

Archive files, SQLite databases and the search index are kept on the PC. Paperless-ngx keeps its own originals. Back up the archive and its configuration before switching PCs or profiles. External mail, WebDAV, sharing and workflows use the destinations you configure. Document text or page images can reach a model when you request analysis.

In the built-in archive settings you can choose where files are stored. Use the desktop app for uploads, workflows and library administration.

Paperless-AI is distributed under the MIT license. See the [upstream guides](https://github.com/clusterzx/paperless-ai/tree/main/docs/guide) for archive features and the [Nimi fork](https://github.com/nimiplatform/paperless-ai/issues) for help with this edition.
