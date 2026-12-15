import hashlib
import io
from pathlib import Path
import runpy
import tarfile
import tempfile
import unittest

module = runpy.run_path(str(Path(__file__).with_name('verify-ffmpeg-source.py')))


class SourcePins(unittest.TestCase):
    def test_file_identity(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / 'input'
            file.write_bytes(b'fixture')
            digest = hashlib.sha256(b'fixture').hexdigest()
            module['verify'](file, digest)
            with self.assertRaises(ValueError):
                module['verify'](file, '0' * 64)
            file.unlink()
            with self.assertRaises(FileNotFoundError):
                module['verify'](file, digest)

    def test_patch_identity_separate_from_container(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / 'electron-fixture.tar.gz'
            with tarfile.open(file, 'w:gz') as archive:
                info = tarfile.TarInfo(module['PATCH'])
                info.size = 1
                archive.addfile(info, io.BytesIO(b'x'))
            module['SOURCES'][file.name] = hashlib.sha256(file.read_bytes()).hexdigest()
            with self.assertRaisesRegex(ValueError, 'patch mismatch'):
                module['check'](file.name, file.parent)


if __name__ == '__main__':
    unittest.main()
