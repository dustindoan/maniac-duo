// The files our own voices are made from, pinned. The speech model and the voices come from
// Hugging Face at fixed commits, so they can't change under us; the program that runs them,
// phonon-tts, is served by this site. A browser fetches any of it only once its player has
// agreed to, and then keeps it. tools/check-voices.ts downloads every pinned file and checks it
// against the size and checksum here: run it whenever a pin changes.

/** phonon-tts, which runs the model in a worker. package.json pins exactly this version. */
export const RUNTIME_VERSION = '0.9.0';
/** Where this site serves it, relative to the page. tools/build-web.ts copies it there. */
export const RUNTIME_DIR = `voices/phonon-tts-${RUNTIME_VERSION}/`;
/**
 * What a browser downloads of it: the JavaScript the page and its worker load, and one of its
 * two single-threaded WebAssembly builds (the same size, give or take 20 KB).
 */
export const RUNTIME_BYTES = 5_626_847;

/** A file at a fixed address, as it was when pinned. */
export interface Pinned {
  url: string;
  bytes: number;
  sha256: string;
}

/** Phonon 31m, English (Apache-2.0). */
const MODEL = 'https://huggingface.co/gradium/phonon-31m-en/resolve/0a1604157a6c659480e779361a61f809451d0d49/';
/** Gradium's ready-made voices for Phonon (Apache-2.0). */
const VOICES = 'https://huggingface.co/gradium/phonon-voices/resolve/48cc4f312168a83651a71485b58640f09ad4bc36/voices/';

export const MODEL_FILES = {
  weights: { url: `${MODEL}model.q8.gguf`, bytes: 64_512_352, sha256: 'a7d9aad2cd6dc66473f24a08bc6d2939030ef4d751ef82349361fbef3272dbae' },
  tokenizer: { url: `${MODEL}tokenizer.json`, bytes: 277_967, sha256: '691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936' },
  config: { url: `${MODEL}config.json`, bytes: 4_634, sha256: 'b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85' },
} satisfies Record<string, Pinned>;

const voice = (id: string, sha256: string): Pinned => ({ url: `${VOICES}${id}.safetensors`, bytes: 256_136, sha256 });

/** Every voice the cast uses (src/voices/cast.ts), by name, and no others: all are fetched up front. */
export const VOICE_FILES: Record<string, Pinned> = {
  Easton: voice('LMDIYE0Oa377Qh6Z', '45c582673cb20edb04ddcca2b5a8865ddfb0a82599efadb269021e87d20fbdd4'),
  Lottie: voice('m9MxpY6IUGXtWp76', 'a906ebf17e43fded12b3d6bd077abb2df33bc86eff51c1beeb82e5d416527db3'),
  Miles: voice('d9XCyhjo4JhkHF1d', 'eab20e4f159b48cfbc01b1885804e24f681f80e7a64f909182763a4e3361bee8'),
  Micah: voice('40QrMVgAxFiUnP9f', '0de1098d1051686a138d068e83ff09deb5053328bc74ec9541a1fdb90bfc24da'),
  'Fennick the Young Elf': voice('cXoIXJ2llS8S0WOW', 'a05944e4c69d61d10d66f689175ba0b081930df2d77b22f04d00ac40d3d69ecb'),
  Juniper: voice('NIWIOv5vTi5eRMj8', '444378eb06b7c492b86e8fc7d13e4db1a3c0cf3e68891a960bf6f0a41a13ef35'),
  Trevor: voice('0zLApsZfVLLNaEGl', 'dc1341c8937af5534e6bbcc5c0fc5e7c10312229b59061228074f93683fe2261'),
  'Master Aldric': voice('gSgG5Tor0GPEnqzC', 'a83430cc022b85c83753f859f9e44f406651646dab994fced8ef7a9a88005971'),
  'Morwenna of the Deep': voice('nOykTmcH9ydsGGIc', '2ff2db91e70648623df8d42c0dcd7c336b2f14cb4362d602a20f292a4d862154'),
  Russell: voice('_6Aslh2DxfmnRLmP', 'beae9e4030efce0a935fcb0f807dc0784d598bcaa87ad4aacb047436b1eaa411'),
  'Old Mortlake': voice('lX3LavMNdlIbgEHH', 'd3f9429205e5906dcd3c78edaf7c9d5148c7e389e34c82c86f72f154adb5d923'),
  Azgorath: voice('dGyGDKo2osj7h3s7', '83900e020c14946426614c6553c5a138ba6277e1aaa69832223bd0f0f8b73893'),
  'Grub the Ogre': voice('cYtsRSxV5q9IMehn', 'b30fa847686ec1eb6be8c5bea4b6a5c5076ea66c3ff053cf98210a155d8aad1e'),
  'The Thing Under the Stairs': voice('GXaSqMEmOg12OIYb', 'bfa37bac98aefbb9de80f792c47d01a0f9e3b94e73776169040c249c8b722759'),
  Brooklyn: voice('D6COLz20Hw7uh3UK', 'b7bf782fc1bc8b4f6200becee34d2b40f97a11bdcea0d0385e0880a3d70fda8f'),
  Preston: voice('qIxlZ7Ei8KvWlyQH', '6e04b84d3ae8751b22bca0a4f63936f9cb648f4f2182b2d0788071ea1c0b68a1'),
};

/** Everything a browser downloads for our voices, the first time. */
export const DOWNLOAD_BYTES = [...Object.values(MODEL_FILES), ...Object.values(VOICE_FILES)].reduce((n, f) => n + f.bytes, RUNTIME_BYTES);
