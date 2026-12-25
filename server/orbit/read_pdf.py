"""Parse untrusted PDFs outside the main API process with resource limits."""
import io
import json
import resource
import sys

resource.setrlimit(resource.RLIMIT_AS, (220*1024**2,)*2)
resource.setrlimit(resource.RLIMIT_CPU, (5,5))
from pypdf import PdfReader

pdf = PdfReader(io.BytesIO(sys.stdin.buffer.read(1048577)))
if pdf.is_encrypted or len(pdf.pages)>30:
    raise ValueError("Encrypted or too many pages")
pages = []
for i,page in enumerate(pdf.pages):
    pages.append((f"Page {i+1}", page.extract_text() or ""))
    if sum(len(t) for _,t in pages)>30000:
        raise ValueError("Document too long")
print(json.dumps(pages))
