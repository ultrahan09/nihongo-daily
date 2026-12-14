// Tatoeba(https://tatoeba.org)에서 일본어-한국어 문장 쌍을 모아 data/sentences.js 를 만든다.
// 사용: node scripts/fetch.mjs        (원본 수집 + 빌드)
//       node scripts/fetch.mjs build  (이미 받은 raw.json 으로 빌드만)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'scripts', 'raw.json');
const OUT = join(ROOT, 'data', 'sentences.js');

const TARGET = 1000;
const LENGTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const PAGES_PER_LENGTH = 28;
const DELAY_MS = 350;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchPage(len, page) {
  const q = new URLSearchParams({
    from: 'jpn', to: 'kor', trans_filter: 'limit', trans_to: 'kor', trans_link: 'direct',
    orphans: 'no', unapproved: 'no', word_count_min: len, word_count_max: len,
    sort: 'created', page,
  });
  const url = `https://tatoeba.org/en/api_v0/search?${q}`;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'daily-sentence-builder/1.0' } });
      if (res.ok) return await res.json();
      if (res.status === 400 || res.status === 404) return null;
    } catch { /* 재시도 */ }
    await sleep(1500 * attempt);
  }
  return null;
}

async function collect() {
  const raw = existsSync(RAW) ? JSON.parse(await readFile(RAW, 'utf8')) : {};
  for (const len of LENGTHS) {
    let pageCount = PAGES_PER_LENGTH;
    for (let page = 1; page <= Math.min(pageCount, PAGES_PER_LENGTH); page++) {
      const j = await fetchPage(len, page);
      if (!j || !j.results?.length) break;
      pageCount = j.paging?.Sentences?.pageCount ?? pageCount;
      for (const r of j.results) {
        const ko = (r.translations || []).flat().filter((t) => t.lang === 'kor').map((t) => t.text);
        const tr = (r.transcriptions || []).find((t) => t.script === 'Hrkt');
        raw[r.id] = { id: r.id, ja: r.text, furi: tr?.text ?? null, ko, by: r.user?.username ?? null };
      }
      await sleep(DELAY_MS);
    }
    await writeFile(RAW, JSON.stringify(raw));
    console.log(`len ${len}: 누적 ${Object.keys(raw).length}`);
  }
  return raw;
}

// --- 선별 ---
const NAMES = /トム|メアリー|メアリ|ジョン|ケン|ボブ|マリア|ナンシー|ジム|ビル|ジャック|ベティ|マイク|ジェーン|アリス/;
const CONVERSATIONAL = /(ですか|ますか|ません|ました|ましょう|ください|下さい|です|ます|だよ|だね|よね|かな|でしょう|だろう|ない|たい|よ|ね|の|か|わ|ぞ|な)[。？！?!…]*$/;

function score(s) {
  let n = 0;
  if (/[？?]/.test(s.ja)) n += 3;
  if (/[！!]/.test(s.ja)) n += 1;
  if (CONVERSATIONAL.test(s.ja)) n += 2;
  if (/(私|僕|俺|あなた|君|これ|それ|あれ|どこ|何|いつ|誰|どう|ちょっと|もう|まだ|本当|大丈夫|ありがとう|すみません|ごめん|お願い)/.test(s.ja)) n += 2;
  const len = [...s.ja].length;
  if (len >= 6 && len <= 14) n += 2;
  return n;
}

// 날짜와 무관하게 항상 같은 순서가 나오도록 시드 고정 셔플
function shuffle(arr, seed = 20261208) {
  let x = seed;
  const rnd = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function build(raw) {
  const seen = new Set();
  const pool = [];
  for (const s of Object.values(raw)) {
    const ja = s.ja.trim();
    const len = [...ja].length;
    if (len < 4 || len > 20) continue;
    if (/[A-Za-zＡ-Ｚａ-ｚ]/.test(ja)) continue;
    if (!/[぀-ヿ]/.test(ja)) continue;
    if (NAMES.test(ja)) continue;
    if (!s.furi) continue;
    const ko = s.ko.map((k) => k.trim()).filter((k) => /[가-힣]/.test(k) && !/[぀-ヿ]/.test(k));
    if (!ko.length) continue;
    const key = ja.replace(/[。、！？!?…\s]/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    pool.push({ id: s.id, ja, furi: s.furi, ko: ko[0], by: s.by });
  }
  pool.sort((a, b) => score(b) - score(a) || a.id - b.id);
  const picked = shuffle(pool.slice(0, TARGET));
  await mkdir(dirname(OUT), { recursive: true });
  const header = '// 출처: Tatoeba (https://tatoeba.org) — CC BY 2.0 FR. scripts/fetch.mjs 로 생성됨.\n';
  await writeFile(OUT, `${header}window.SENTENCES = ${JSON.stringify(picked)};\n`);
  console.log(`후보 ${pool.length}개 중 ${picked.length}개 저장 → data/sentences.js`);
}

const raw = process.argv[2] === 'build' ? JSON.parse(await readFile(RAW, 'utf8')) : await collect();
await build(raw);
