import { readFileSync } from 'node:fs';
import { prisma } from '../lib/db';

// Applique un fichier SQL instruction par instruction (les blocs $$ ... $$ sont préservés).
async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Usage : apply-sql.ts <fichier.sql>');
  const sql = readFileSync(file, 'utf8').replace(/^--.*$/gm, '');
  const parts: string[] = [];
  let buf = '';
  let inDollar = false;
  for (const line of sql.split('\n')) {
    if ((line.match(/\$\$/g) || []).length % 2 === 1) inDollar = !inDollar;
    buf += line + '\n';
    if (!inDollar && line.trim().endsWith(';')) { parts.push(buf.trim()); buf = ''; }
  }
  if (buf.trim()) parts.push(buf.trim());
  for (const p of parts) { await prisma.$executeRawUnsafe(p); console.log('OK :', p.split('\n')[0]); }
}
main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
