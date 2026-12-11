import { existsSync, readFileSync, readdirSync, realpathSync, lstatSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { erro, gravarAtomico } from '../../ops/comum/util.mjs';
import { acharSegredos } from '../../ops/empresa/git-sync.mjs';
import { problemasDaSkill } from '../../ops/skills/skills.mjs';

export const LIMITE_MD = 32768;
export { erro };
export function validarTexto(texto, limite = LIMITE_MD) {
 if (typeof texto !== 'string' || texto.includes('\0')) throw erro(400,'Texto inválido.');
 if (Buffer.byteLength(texto) > limite) throw erro(413,'Texto acima do limite.');
 if (acharSegredos(texto).length) throw erro(400,'Remova senhas, tokens e chaves do texto.');
 return texto;
}
function pastaSkill(raiz, skill) {
 if (typeof skill !== 'string' || !/^[a-z][a-z0-9-]*$/.test(skill)) throw erro(400,'Skill inválida.');
 const indice = readFileSync(join(raiz,'SKILLS.md'),'utf8');
 if (![...indice.matchAll(/^\|\s*`([a-z][a-z0-9-]*)`\s*\|/gm)].some(m=>m[1]===skill)) throw erro(404,'Skill não encontrada.');
 const base = resolve(realpathSync(raiz),'Skills');
 const pasta = resolve(base,skill);
 for (const caminho of [base,pasta]) {
  if (lstatSync(caminho).isSymbolicLink() || realpathSync(caminho)!==caminho) throw erro(403,'Caminho não permitido.');
 }
 return pasta;
}
function caminhoMD(pasta,nome) {
 if (typeof nome!=='string' || !nome.endsWith('.md') || nome.split('/').some(p=>!p || p==='.' || p==='..') || nome.includes('\\')) throw erro(400,'Arquivo inválido.');
 let caminho = pasta;
 for (const parte of nome.split('/')) {
  caminho = join(caminho,parte);
  if (lstatSync(caminho).isSymbolicLink()) throw erro(403,'Caminho não permitido.');
 }
 if (!lstatSync(caminho).isFile() || relative(pasta,realpathSync(caminho)).startsWith('..')) throw erro(403,'Caminho não permitido.');
 return caminho;
}
function ler(pasta,nome) {
 const caminho = caminhoMD(pasta,nome);
 if (lstatSync(caminho).size > LIMITE_MD) throw erro(413,'Arquivo acima do limite.');
 const conteudo=validarTexto(readFileSync(caminho,'utf8'));
 return {nome,conteudo,revisao:createHash('sha256').update(conteudo).digest('hex')};
}
export function listarSkill(raiz,skill) {
 const pasta=pastaSkill(raiz,skill), arquivos=[];
 function visitar(dir,prefixo='') {
  for (const item of readdirSync(dir,{withFileTypes:true})) {
   const nome=prefixo+item.name;
   if (item.isSymbolicLink()) throw erro(403,'Caminho não permitido.');
   if (item.isDirectory()) visitar(join(dir,item.name),nome+'/');
   else if (item.isFile() && nome.endsWith('.md')) arquivos.push(ler(pasta,nome));
  }
 }
 visitar(pasta);
 return arquivos.sort((a,b)=>a.nome==='SKILL.md'?-1:b.nome==='SKILL.md'?1:a.nome.localeCompare(b.nome));
}
// Nome e primeira linha da descrição de cada skill do índice, para o autocomplete `/` da conversa.
// O nome da skill para o dono: o primeiro "# " do SKILL.md; sem ele, o slug em palavras ("fechar-mes" vira "Fechar mes").
export function tituloDaSkill(conteudo, slug) {
 const corpo = String(conteudo ?? '').replace(/^---\r?\n[\s\S]*?\r?\n---/, '');
 const h1 = /^# (.+)$/m.exec(corpo)?.[1].trim();
 if (h1) return h1;
 const t = String(slug).replace(/[-_]+/g, ' ').trim();
 return t ? t[0].toUpperCase() + t.slice(1) : String(slug);
}
export function resumirSkills(raiz) {
 const indice = readFileSync(join(raiz,'SKILLS.md'),'utf8'), lista = [];
 for (const [,nome] of indice.matchAll(/^\|\s*`([a-z][a-z0-9-]*)`\s*\|/gm)) {
  let descricao = '', contaClaude = '', titulo = '';
  try {
   const conteudo = ler(pastaSkill(raiz,nome),'SKILL.md').conteudo, cab = conteudo.match(/^---\r?\n([\s\S]*?)\r?\n---/);
   titulo = tituloDaSkill(conteudo, nome);
   descricao = cab?.[1].match(/^description:\s*(.*)$/m)?.[1].replace(/^["']|["']$/g,'').trim() ?? '';
   contaClaude = cab?.[1].match(/^conta-claude:\s*(.*)$/m)?.[1].replace(/^["']|["']$/g,'').trim() ?? '';
  } catch { continue; }
  lista.push({nome,titulo,descricao:descricao.slice(0,160),...(contaClaude && {contaClaude})});
 }
 return lista.sort((a,b)=>a.nome.localeCompare(b.nome));
}
export function lerSkill(raiz,skill,nome) { return ler(pastaSkill(raiz,skill),nome); }
// Troca só a linha `conta-claude:` do frontmatter; o resto do texto fica byte a byte igual.
export function trocarContaDaSkill(conteudo, conta) {
 const texto=String(conteudo??'');
 const m=texto.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
 if (!m) throw erro(400,'O SKILL.md não tem frontmatter.');
 const eol=m[1].includes('\r\n')?'\r\n':'\n', linhas=m[2].split(/\r?\n/), i=linhas.findIndex(l=>/^conta-claude:/.test(l));
 if (conta == null || conta === '') { if (i>=0) linhas.splice(i,1); }
 else { const linha=`conta-claude: ${conta}`; if (i>=0) linhas[i]=linha; else linhas.push(linha); }
 return m[1]+linhas.join(eol)+m[3]+texto.slice(m[0].length);
}
export function caminhoDaSkill(raiz,skill) { return caminhoMD(pastaSkill(raiz,skill),'SKILL.md'); }
export function salvarSkill(raiz,{skill,nome,conteudo,revisao}) {
 validarTexto(conteudo);
 const pasta=pastaSkill(raiz,skill), atual=ler(pasta,nome);
 if (typeof revisao!=='string' || revisao!==atual.revisao) throw erro(409,'O arquivo mudou. Reabra antes de salvar.');
 const caminho=caminhoMD(pasta,nome), temporario=join(pasta,'.editor-'+randomUUID());
 if (nome==='SKILL.md') {
  const casosArq=join(pasta,'casos.json');
  if (existsSync(casosArq)) {
   let casos;
   try { casos=JSON.parse(readFileSync(casosArq,'utf8')); } catch { casos=null; }
   const contrato=casos ? problemasDaSkill({nome:skill,conteudo,casos}) : {ok:false,erros:['casos.json inválido']};
   if (!contrato.ok) throw erro(400,`A skill não passou no contrato: ${contrato.erros.join('; ')}`);
  }
 }
 // Operação síncrona: duas gravações deste processo não intercalam revisão e rename.
 try { writeFileSync(temporario,conteudo,{flag:'wx',mode:lstatSync(caminho).mode & 0o777}); renameSync(temporario,caminho); }
 finally {rmSync(temporario,{force:true});}
 return ler(pasta,nome);
}

// Apagar pelo painel: a pasta da skill sai e a linha dela sai do SKILLS.md. O git guarda o histórico.
export function removerSkill(raiz, skill) {
 const pasta=pastaSkill(raiz,skill), indice=join(raiz,'SKILLS.md');
 const linhas=readFileSync(indice,'utf8').split('\n').filter(l=>!new RegExp('^\\|\\s*`'+skill+'`\\s*\\|').test(l));
 rmSync(pasta,{recursive:true,force:true});
 gravarAtomico(indice,linhas.join('\n'));
 return {skill,mexidos:[`Skills/${skill}/`,'SKILLS.md']};
}
