"""Fetch the Overture Maps road segments that touch the All Auckland bounds.

Usage: python -I fetch_overture.py <out.parquet> [--release 2026-12-16.0]

Without --release the newest release in the bucket is used. The bounding-box filter lets pyarrow
skip every row group outside Auckland, so about 30 MB is kept from a worldwide dataset.
HTTPS_PROXY and SSL_CERT_FILE are used when they are set.
"""

import argparse
import os

import pyarrow.dataset as ds
import pyarrow.parquet as pq
from pyarrow import fs

BUCKET = "overturemaps-us-west-2"
REGION = "us-west-2"
# The bounds of the "auckland" map in src/data/maps.ts.
SOUTH, WEST, NORTH, EAST = -37.12, 174.45, -36.55, 175.2
COLUMNS = [
    "id",
    "geometry",
    "subtype",
    "class",
    "subclass",
    "names",
    "road_flags",
    "road_surface",
    "access_restrictions",
    "subclass_rules",
]


def open_bucket() -> fs.S3FileSystem:
    options = {}
    if os.environ.get("HTTPS_PROXY"):
        options["proxy_options"] = os.environ["HTTPS_PROXY"]
    if os.environ.get("SSL_CERT_FILE"):
        options["tls_ca_file_path"] = os.environ["SSL_CERT_FILE"]
    return fs.S3FileSystem(
        anonymous=True, region=REGION, request_timeout=300, connect_timeout=30, **options
    )


def latest_release(s3: fs.S3FileSystem) -> str:
    folders = s3.get_file_info(fs.FileSelector(f"{BUCKET}/release"))
    # Release names start with an ISO date, so the last one in text order is the newest.
    return max(folder.base_name for folder in folders if folder.type == fs.FileType.Directory)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("out")
    parser.add_argument("--release")
    args = parser.parse_args()

    s3 = open_bucket()
    release = args.release or latest_release(s3)
    dataset = ds.dataset(
        f"{BUCKET}/release/{release}/theme=transportation/type=segment",
        filesystem=s3,
        format="parquet",
    )
    in_bounds = (
        (ds.field("bbox", "xmin") <= EAST)
        & (ds.field("bbox", "xmax") >= WEST)
        & (ds.field("bbox", "ymin") <= NORTH)
        & (ds.field("bbox", "ymax") >= SOUTH)
    )
    table = dataset.to_table(filter=in_bounds, columns=COLUMNS)
    # build_seeds.py reads the release back to name it in the generated file.
    metadata = {**(table.schema.metadata or {}), b"overture_release": release.encode()}
    pq.write_table(table.replace_schema_metadata(metadata), args.out, compression="zstd")
    print(f"release {release}: {table.num_rows} segments written to {args.out}")


if __name__ == "__main__":
    main()
