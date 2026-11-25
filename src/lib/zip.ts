// A small streaming ZIP writer ("stored", no compression: MP4s don't shrink). Sizes and CRCs go in data
// descriptors after each file, so nothing has to be read twice. Fine for files under 4 GB.
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crcUpdate(crc: number, buf: Buffer) {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A ZIP of the given files as a web stream. `name` is the path inside the ZIP (ASCII). */
export function zipStream(files: { name: string; path: string }[]): ReadableStream<Uint8Array> {
  const central: Buffer[] = [];
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const push = (b: Buffer) => {
        controller.enqueue(new Uint8Array(b));
        offset += b.length;
      };
      try {
        for (const f of files) {
          const name = Buffer.from(f.name, "utf8");
          const start = offset;
          const local = Buffer.alloc(30);
          local.writeUInt32LE(0x04034b50, 0);
          local.writeUInt16LE(20, 4); // version needed
          local.writeUInt16LE(0x0808, 6); // data descriptor + UTF-8 names
          local.writeUInt16LE(0, 8); // stored
          local.writeUInt16LE(name.length, 26);
          push(Buffer.concat([local, name]));
          let crc = 0;
          let size = 0;
          await stat(f.path);
          for await (const chunk of createReadStream(f.path)) {
            const buf = chunk as Buffer;
            crc = crcUpdate(crc, buf);
            size += buf.length;
            push(buf);
          }
          const desc = Buffer.alloc(16);
          desc.writeUInt32LE(0x08074b50, 0);
          desc.writeUInt32LE(crc, 4);
          desc.writeUInt32LE(size, 8);
          desc.writeUInt32LE(size, 12);
          push(desc);
          const entry = Buffer.alloc(46);
          entry.writeUInt32LE(0x02014b50, 0);
          entry.writeUInt16LE(20, 4);
          entry.writeUInt16LE(20, 6);
          entry.writeUInt16LE(0x0808, 8);
          entry.writeUInt16LE(0, 10);
          entry.writeUInt32LE(crc, 16);
          entry.writeUInt32LE(size, 20);
          entry.writeUInt32LE(size, 24);
          entry.writeUInt16LE(name.length, 28);
          entry.writeUInt32LE(start, 42);
          central.push(Buffer.concat([entry, name]));
        }
        const dir = Buffer.concat(central);
        const dirStart = offset;
        push(dir);
        const end = Buffer.alloc(22);
        end.writeUInt32LE(0x06054b50, 0);
        end.writeUInt16LE(files.length, 8);
        end.writeUInt16LE(files.length, 10);
        end.writeUInt32LE(dir.length, 12);
        end.writeUInt32LE(dirStart, 16);
        push(end);
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
}
