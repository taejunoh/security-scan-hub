"""Offline negative controls for a recipient replay."""
import hashlib
import io
from pathlib import Path
import runpy
import tarfile
import tempfile
import unittest
import zipfile

verify = runpy.run_path(str(Path(__file__).with_name('verify-recipient.py')))
kit = verify['kit']


class RecipientTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)

    def test_source_tree_recompression_and_changes(self):
        sha = hashlib.sha256(b'library').hexdigest()
        expected = hashlib.sha256(f'{sha}  code.c\n'.encode()).hexdigest()
        for i, name in enumerate(['code.c', 'code.c', 'changed.c', '../escape', 'code.c']):
            archive = self.root / 'lib.tar.gz'
            with tarfile.open(archive, 'w:gz') as tar:
                item = tarfile.TarInfo(name)
                item.mtime = i
                item.size = 7
                tar.addfile(item, io.BytesIO(b'library' if i < 4 else b'changed'))
            output = self.root / str(i)
            if i < 2:
                kit['unpack_tree'](archive, output, expected)
                self.assertEqual((output / name).read_bytes(), b'library')
            else:
                with self.assertRaises(ValueError):
                    kit['unpack_tree'](archive, output, expected)
                self.assertFalse(output.exists())

    def test_wrong_external_hash_and_unsafe_paths(self):
        archive = self.root / 'kit.zip'
        with zipfile.ZipFile(archive, 'w') as bundle:
            bundle.writestr('../escape', b'bad')
        work = self.root / 'work'
        with self.assertRaisesRegex(ValueError, 'digest mismatch'):
            kit['restore'](archive, '0' * 64, work)
        self.assertFalse(work.exists())
        with self.assertRaisesRegex(ValueError, 'Unsafe path'):
            kit['restore'](archive, kit['digest'](archive), work)
        self.assertFalse((self.root / 'escape').exists())

    def test_installed_copy_must_match_and_exclude_registration(self):
        ref = self.root / 'ref'
        install = self.root / 'install'
        for folder in (ref, install):
            folder.mkdir()
            (folder / 'ffmpeg.dll').write_bytes(b'original')
        (install / 'AppxManifest.xml').write_bytes(b'registration')
        copy = self.root / 'copy'
        verify['copy_installed'](ref, install, copy)
        self.assertFalse((copy / 'AppxManifest.xml').exists())
        (copy / 'ffmpeg.dll').write_bytes(b'new')
        self.assertEqual((install / 'ffmpeg.dll').read_bytes(), b'original')
        with self.assertRaisesRegex(ValueError, 'payload mismatch'):
            verify['copy_installed'](copy, install, self.root / 'other')

    def test_smoke_directory_cleanup(self):
        with self.assertRaisesRegex(RuntimeError, 'interrupted'):
            with verify['smoke_directory']() as root:
                self.assertTrue(root.is_dir())
                (root / 'data').write_bytes(b'private')
                raise RuntimeError('interrupted')
        self.assertFalse(root.exists())

    def test_require_marker_and_actual_report(self):
        marker = self.root / 'marker'
        summary = {'status': 'passed', 'recipientAudio': True, 'demoScan': {'reportsReady': True},
                   'nativeScan': {'reportsReady': True, 'storeReportOnDisk': True, 'recommendationVisible': True}}
        smoke = {'status': 'passed', 'summary': summary}
        with self.assertRaises(ValueError):
            verify['check_smoke'](smoke, marker)
        verify['check_smoke'](smoke, marker, True)
        with self.assertRaisesRegex(ValueError, 'PCM'):
            verify['check_smoke'](smoke | {'summary': summary | {'recipientAudio': False}}, marker, True)
        marker.write_bytes(verify['MARKER'])
        verify['check_smoke'](smoke, marker)
        for key in summary['nativeScan']:
            with self.subTest(key=key), self.assertRaises(ValueError):
                verify['check_smoke'](smoke | {'summary': summary | {
                    'nativeScan': summary['nativeScan'] | {key: False}}}, marker)


if __name__ == '__main__':
    unittest.main()
