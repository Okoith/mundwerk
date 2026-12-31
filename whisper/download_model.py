"""Puts the model into the image while it is built. The finished container has no internet."""

import sys
import time

from huggingface_hub import snapshot_download

FILES = ["config.json", "preprocessor_config.json", "model.bin", "tokenizer.json", "vocabulary.*"]
ATTEMPTS = 5


def main(model: str, revision: str, folder: str) -> None:
    for attempt in range(1, ATTEMPTS + 1):
        try:
            # The revision is a commit. Whoever changes the model later changes nothing here.
            snapshot_download(model, revision=revision, local_dir=folder, allow_patterns=FILES)
            return
        except Exception as error:
            # A failed build also stops the update of the app, so a short outage must not be enough.
            print(f"Attempt {attempt} of {ATTEMPTS} failed: {error}", file=sys.stderr)
            if attempt == ATTEMPTS:
                raise
            time.sleep(15 * attempt)


if __name__ == "__main__":
    main(*sys.argv[1:4])
