"""Run once from the repository root to install local speech weights."""
from huggingface_hub import snapshot_download
from faster_whisper import WhisperModel
from dotenv import load_dotenv

load_dotenv("backend/.env")
from app.speech import MODEL

if __name__ == "__main__":
    name = MODEL.name.removeprefix("whisper-")
    snapshot_download("Systran/faster-whisper-" + name, local_dir=MODEL,
                      allow_patterns=["config.json", "model.bin", "tokenizer.json", "vocabulary.*"])
    WhisperModel(str(MODEL), device="cpu", compute_type="int8", local_files_only=True)
    (MODEL / ".ready").touch()
    print("Local speech model ready.")
