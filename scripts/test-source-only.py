import hashlib
from pathlib import Path
import runpy
import unittest

guard = runpy.run_path(str(Path(__file__).with_name('source-only.py')))
inspect_file = guard['inspect_file']


class DistributionHold(unittest.TestCase):
    def test_source_and_pinned_notice(self):
        inspect_file('src/new.mjs', b'export default 1', {})
        data = b'PK\x03\x04notice'
        pins = {'notices.zip': hashlib.sha256(data).hexdigest()}
        inspect_file('notices.zip', data, pins)
        with self.assertRaises(ValueError):
            inspect_file('notices.zip', data + b'x', pins)

    def test_forbidden_payloads(self):
        for name in ['app.MSIX', 'dist/app.ZIP', 'foo.App/Contents/Info.plist',
                     'setup.DMG', 'windows.exe', 'private/custody.json', 'cert.pfx',
                     '.github/workflows/new.yml']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                inspect_file(name, b'test', {})
        for data in (b'MZexe', b'\x7fELF\0', b'PK\x03\x04', b'version https://git-lfs.github.com/spec/v1'):
            with self.assertRaises(ValueError):
                inspect_file('docs/readme.md', data, {})

    def test_workflows_remain_read_only(self):
        for path in Path('.github/workflows').glob('*'):
            text = path.read_text()
            self.assertIn('contents: read', text)
            self.assertNotRegex(text, r'(?i)upload-artifact|contents:\s*write|gh release (create|edit|upload)|store_identity_name|npm publish')

    def test_tags_rejected(self):
        with self.assertRaises(ValueError):
            list(guard['outgoing'](['local abc refs/tags/release 000']))


if __name__ == '__main__':
    unittest.main()
