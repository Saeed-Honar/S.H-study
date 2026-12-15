@echo off
cd /d "%~dp0"
echo Starting McGee Ph/D Study Web App at http://localhost:8765 ...
start "" "http://localhost:8765"
"E:\دانشگاه\pdf2md\.venv\Scripts\python.exe" -m http.server 8765
