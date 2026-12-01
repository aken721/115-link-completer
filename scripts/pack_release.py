"""
把本项目封装成发布包：CRX3 + unpacked 目录 + ZIP。
用法：
  python scripts/pack_release.py            # 115 浏览器专用版（含 chrome://transfer-frame 白名单）
  python scripts/pack_release.py --generic  # 通用 Chromium 版（Chrome/Edge 等，去掉 chrome:// 白名单）
依赖：cryptography, protobuf
"""
import hashlib
import io
import json
import os
import shutil
import struct
import sys
import zipfile

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from google.protobuf import descriptor_pb2, descriptor_pool, message_factory

GENERIC = '--generic' in sys.argv

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(
    os.path.dirname(ROOT),
    '115-link-completer-generic-release' if GENERIC else '115-link-completer-release',
)
os.makedirs(OUT, exist_ok=True)

name = '115-link-completer' + ('-generic' if GENERIC else '')
PEM = os.path.join(OUT, name + '.pem')

manifest = json.load(open(os.path.join(ROOT, 'manifest.json'), encoding='utf-8'))
version = manifest['version']

if GENERIC:
    # chrome:// 匹配项在标准 Chrome/Edge 中属于非法 scheme（除非开实验开关），通用版去掉
    pkg_manifest = json.loads(json.dumps(manifest))
    drop = ('chrome://transfer-frame/*', 'chrome://mini_download_frame/*')
    pkg_manifest['content_scripts'][0]['matches'] = [
        m for m in pkg_manifest['content_scripts'][0]['matches'] if m not in drop
    ]
    pkg_manifest['host_permissions'] = [
        m for m in pkg_manifest['host_permissions'] if m not in drop
    ]
else:
    pkg_manifest = manifest

override = {
    'manifest.json': json.dumps(pkg_manifest, ensure_ascii=False, indent=2).encode('utf-8')
}

# ---------- protobuf 定义（Chromium crx3.proto） ----------
fd = descriptor_pb2.FileDescriptorProto()
fd.name = 'crx3.proto'
fd.package = 'crx_file'


def add_field(msg, name_, number, type_, repeated=False, type_name=None):
    f = msg.field.add()
    f.name = name_
    f.number = number
    f.label = (descriptor_pb2.FieldDescriptorProto.LABEL_REPEATED if repeated
               else descriptor_pb2.FieldDescriptorProto.LABEL_OPTIONAL)
    f.type = type_
    if type_name:
        f.type_name = type_name


proof = fd.message_type.add()
proof.name = 'AsymmetricKeyProof'
add_field(proof, 'public_key', 1, descriptor_pb2.FieldDescriptorProto.TYPE_BYTES)
add_field(proof, 'signature', 2, descriptor_pb2.FieldDescriptorProto.TYPE_BYTES)

signed = fd.message_type.add()
signed.name = 'SignedData'
add_field(signed, 'crx_id', 1, descriptor_pb2.FieldDescriptorProto.TYPE_BYTES)

header_msg = fd.message_type.add()
header_msg.name = 'CrxFileHeader'
add_field(header_msg, 'sha256_with_rsa', 2,
          descriptor_pb2.FieldDescriptorProto.TYPE_MESSAGE, True,
          '.crx_file.AsymmetricKeyProof')
add_field(header_msg, 'sha256_with_ed25519', 3,
          descriptor_pb2.FieldDescriptorProto.TYPE_MESSAGE, True,
          '.crx_file.AsymmetricKeyProof')
add_field(header_msg, 'signed_header_data', 10000,
          descriptor_pb2.FieldDescriptorProto.TYPE_BYTES)

pool = descriptor_pool.DescriptorPool()
pool.Add(fd)
try:
    CrxFileHeader = message_factory.GetMessageClass(
        pool.FindMessageTypeByName('crx_file.CrxFileHeader'))
    SignedData = message_factory.GetMessageClass(
        pool.FindMessageTypeByName('crx_file.SignedData'))
    Proof = message_factory.GetMessageClass(
        pool.FindMessageTypeByName('crx_file.AsymmetricKeyProof'))
except AttributeError:
    factory = message_factory.MessageFactory(pool)
    CrxFileHeader = factory.GetPrototype(
        pool.FindMessageTypeByName('crx_file.CrxFileHeader'))
    SignedData = factory.GetPrototype(
        pool.FindMessageTypeByName('crx_file.SignedData'))
    Proof = factory.GetPrototype(
        pool.FindMessageTypeByName('crx_file.AsymmetricKeyProof'))

# ---------- 密钥 ----------
if os.path.exists(PEM):
    private_key = serialization.load_pem_private_key(open(PEM, 'rb').read(), password=None)
else:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    with open(PEM, 'wb') as f:
        f.write(private_key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.TraditionalOpenSSL,
            encryption_algorithm=serialization.NoEncryption()))

pub_der = private_key.public_key().public_bytes(
    encoding=serialization.Encoding.DER,
    format=serialization.PublicFormat.SubjectPublicKeyInfo)
crx_id = hashlib.sha256(pub_der).digest()[:16]

signed_data = SignedData()
signed_data.crx_id = crx_id
signed_header_data = signed_data.SerializeToString()
signature = private_key.sign(signed_header_data, padding.PKCS1v15(), hashes.SHA256())

header = CrxFileHeader()
p = header.sha256_with_rsa.add()
p.public_key = pub_der
p.signature = signature
header.signed_header_data = signed_header_data
header_bytes = header.SerializeToString()

# ---------- 收集发布文件 ----------
INCLUDE_DIRS = ['src', 'icons']
INCLUDE_FILES = ['manifest.json', 'README.md']
files = []
for d in INCLUDE_DIRS:
    for base, _, names in os.walk(os.path.join(ROOT, d)):
        for n in names:
            full = os.path.join(base, n)
            files.append((os.path.relpath(full, ROOT), full))
for n in INCLUDE_FILES:
    files.append((n, os.path.join(ROOT, n)))


def read_payload(rel, full):
    return override.get(rel) or open(full, 'rb').read()


unpacked = os.path.join(OUT, '%s-%s-unpacked' % (name, version))
if os.path.exists(unpacked):
    shutil.rmtree(unpacked)
for rel, full in files:
    dst = os.path.join(unpacked, rel)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, 'wb') as f:
        f.write(read_payload(rel, full))

zip_path = os.path.join(OUT, '%s-%s.zip' % (name, version))
with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as z:
    for rel, full in files:
        z.writestr(os.path.join('%s-%s' % (name, version), rel), read_payload(rel, full))

buf = io.BytesIO()
with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
    for rel, full in files:
        z.writestr(rel, read_payload(rel, full))
zip_bytes = buf.getvalue()

crx_path = os.path.join(OUT, '%s-%s.crx' % (name, version))
with open(crx_path, 'wb') as f:
    f.write(b'Cr24')
    f.write(struct.pack('<II', 3, len(header_bytes)))
    f.write(header_bytes)
    f.write(zip_bytes)

print('build         :', 'GENERIC' if GENERIC else '115-specific')
print('version       :', version)
print('crx id (hex)  :', crx_id.hex())
print('CRX           :', crx_path, os.path.getsize(crx_path), 'bytes')
print('unpacked      :', unpacked)
print('ZIP           :', zip_path, os.path.getsize(zip_path), 'bytes')
print('private key   :', PEM)
