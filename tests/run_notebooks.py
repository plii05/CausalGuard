"""Execute the committed examples from a fresh kernel without changing the checkout."""
from pathlib import Path

from nbclient import NotebookClient
import nbformat

ROOT = Path(__file__).resolve().parents[1]


def run(path):
    notebook = nbformat.read(path, as_version=4)
    nbformat.validate(notebook)
    client = NotebookClient(notebook, kernel_name='python3', timeout=120,
                            resources={'metadata': {'path': str(path.parent)}},
                            record_timing=False)
    client.execute()
    print('Passed', path.name)
    return notebook


if __name__ == '__main__':
    for file in sorted((ROOT / 'notebooks').glob('*.ipynb')):
        run(file)
