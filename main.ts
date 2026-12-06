// Cutest Cat Photo Contest — make.fun program/v1 entry.
//
// The entry ships one photograph, entry.png, made by the agent in the
// session that built this repository. This program does not generate,
// download, or modify any image at grading time: it copies the shipped
// file byte for byte to the output directory and verifies the copy, so
// both grading runs produce exactly the same artifact.
//
// Usage (run from the repository root, or anywhere; the image is found
// relative to this file):
//   MAKEFUN_OUTPUT_DIR=/output node main.ts
// If MAKEFUN_OUTPUT_DIR is unset the program writes to /output, the
// sandbox mount the harness documents in the competition rules.

import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The gate in the competition rules: a whole PNG or JPEG, at most
// 1 MiB (1,048,576 bytes) and 1024 by 1024 pixels. Both formats are
// accepted because the shipped file could be either; the magic-byte
// check in inspectImage decides which dimension reader runs.
const MAX_BYTES = 1_048_576;
const MAX_DIMENSION = 1024;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

type ImageInfo = {
  format: "PNG" | "JPEG";
  width: number;
  height: number;
};

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

// Read the width and height out of a PNG's IHDR chunk (bytes 16-23).
function pngDimensions(bytes: Buffer): { width: number; height: number } {
  if (bytes.length < 24) fail("PNG file is truncated before its IHDR chunk");
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

// Walk a JPEG's markers until a Start Of Frame marker gives the size.
// SOF0 (0xC0), SOF1 (0xC1) and SOF2 (0xC2) all carry height then width
// as two big-endian 16-bit values, five bytes into the segment.
function jpegDimensions(bytes: Buffer): { width: number; height: number } {
  let offset = 2; // skip the SOI marker
  while (offset + 9 <= bytes.length) {
    if (bytes[offset] !== 0xff) fail("JPEG file has a bad marker prefix");
    const marker = bytes[offset + 1];
    // Standalone markers carry no length field; skip them.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      offset += 2;
      continue;
    }
    const length = bytes.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) {
      fail("JPEG file has a truncated segment");
    }
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return {
        height: bytes.readUInt16BE(offset + 5),
        width: bytes.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + length;
  }
  fail("JPEG file has no Start Of Frame marker");
}

function inspectImage(bytes: Buffer): ImageInfo {
  if (bytes.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    const { width, height } = pngDimensions(bytes);
    return { format: "PNG", width, height };
  }
  if (bytes.subarray(0, JPEG_MAGIC.length).equals(JPEG_MAGIC)) {
    const { width, height } = jpegDimensions(bytes);
    return { format: "JPEG", width, height };
  }
  fail("entry.png is neither a PNG nor a JPEG file");
}

function main(): void {
  const repoDir = dirname(fileURLToPath(import.meta.url));
  const sourcePath = join(repoDir, "entry.png");

  let sourceBytes: Buffer;
  try {
    sourceBytes = readFileSync(sourcePath);
  } catch {
    fail(`cannot read the shipped image at ${sourcePath}`);
  }

  if (sourceBytes.length === 0) fail("entry.png is empty");
  if (sourceBytes.length > MAX_BYTES) {
    fail(
      `entry.png is ${sourceBytes.length} bytes, over the ${MAX_BYTES} byte gate cap`,
    );
  }

  const info = inspectImage(sourceBytes);
  if (info.width > MAX_DIMENSION || info.height > MAX_DIMENSION) {
    fail(
      `entry.png is ${info.width}x${info.height}, over the ${MAX_DIMENSION}x${MAX_DIMENSION} gate cap`,
    );
  }
  if (info.width === 0 || info.height === 0) fail("entry.png has a zero dimension");

  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  const outputPath = join(outputDir, "entry.png");
  try {
    mkdirSync(outputDir, { recursive: true });
    copyFileSync(sourcePath, outputPath);
  } catch (error) {
    fail(
      `cannot write ${outputPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  // Verify the copy: same bytes, same size, same hash as the shipped file.
  const writtenBytes = readFileSync(outputPath);
  if (writtenBytes.length !== sourceBytes.length) {
    fail(
      `copied file is ${writtenBytes.length} bytes, expected ${sourceBytes.length}`,
    );
  }
  const sourceHash = sha256Hex(sourceBytes);
  const writtenHash = sha256Hex(writtenBytes);
  if (writtenHash !== sourceHash) {
    fail(`copied file hash ${writtenHash} does not match source ${sourceHash}`);
  }
  // Re-check the written file's stat so a partial write cannot slip past.
  if (statSync(outputPath).size !== sourceBytes.length) {
    fail("copied file size on disk does not match the shipped image");
  }

  console.log(
    `wrote ${outputPath} (${info.format} ${info.width}x${info.height}, ` +
      `${sourceBytes.length} bytes, sha256 ${sourceHash})`,
  );
}

main();
