"""制作環境で python -m unittest discover -s tests/assets を実行する。"""
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/assets'))
from check_models import MODELS, inspect_model
from people_glb import write_glb


class TestModels(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / 'test.glb'

    def write_model(self, indices):
        # 先頭2バイトは位置と無関係な属性。3頂点とも8バイトずつ進む
        vertices = np.array([[6, -32768, 0, 0], [7, 32767, 0, 0], [8, 0, 32767, 0]], dtype='<i2')
        binary = vertices.tobytes() + struct.pack('<' + 'H' * len(indices), *indices)
        write_glb(self.path, {
            'asset': {'version': '2.0'}, 'buffers': [{}],
            'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
            'scene': 0, 'scenes': [{'nodes': [0]}],
            'nodes': [{'children': [1], 'scale': [2, 3, 4]}, {'mesh': 0}],
            'meshes': [{'primitives': [{'attributes': {'POSITION': 0}, 'indices': 1}]}],
            'bufferViews': [{'buffer': 0, 'byteLength': 24, 'byteStride': 8},
                            {'buffer': 0, 'byteOffset': 24, 'byteLength': len(indices) * 2}],
            'accessors': [
                {'bufferView': 0, 'componentType': 5122, 'type': 'VEC3', 'count': 3, 'byteOffset': 2,
                 'normalized': True, 'min': [-32768, 0, 0], 'max': [32767, 32767, 0]},
                {'bufferView': 1, 'componentType': 5123, 'type': 'SCALAR', 'count': len(indices)}
            ]
        }, binary)

    def test_quantized_mesh(self):
        self.write_model([0, 1, 2, 1, 1, 2])
        original = self.path.read_bytes()
        count, collapsed, size = inspect_model(self.path)
        self.assertEqual((count, collapsed), (2, 1))
        np.testing.assert_allclose(size, [4, 3, 0])
        self.assertEqual(self.path.read_bytes(), original)

    def test_invalid_index(self):
        self.write_model([0, 1, 3])
        with self.assertRaisesRegex(ValueError, '頂点番号'):
            inspect_model(self.path)

    def test_truncated_glb(self):
        self.write_model([0, 1, 2])
        self.path.write_bytes(self.path.read_bytes()[:-4])
        with self.assertRaisesRegex(ValueError, '長さ'):
            inspect_model(self.path)

    def test_skin_scale(self):
        _, _, size = inspect_model(MODELS / 'hero.glb')
        self.assertTrue(1.7 < size[1] < 2.0, size)
