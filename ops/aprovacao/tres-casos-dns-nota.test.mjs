// Decisão do dono (23 dez 2026): com o agente agindo sozinho, mudar DNS (é acesso: trocar o MX desvia o e-mail) e emitir nota fiscal
// (é dinheiro: gera imposto) também pedem. Regra em tres-casos-palavras.mjs. Só ler passa, e nota de anotação não é nota fiscal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACESSO, DINHEIRO, casoQuePergunta, navegadorAge, casoSemCartao } from "./tres-casos.mjs";

const lista = (s) => s.trim().split(/\s+/);
const colado = (n) => n.replaceAll("_", "").toLowerCase();
// Com cartão (`acao_`) e sem, com `_` e colado em minúsculas, como o gateway entrega.
const formas = (n) => [`zq__acao_${n}`, `zq__${n}`, `zq__acao_${colado(n)}`, `zq__${colado(n)}`];
const decide = (nome, p = {}) => (nome.includes("acao_") || nome.startsWith("composio") ? casoQuePergunta(nome, p) : casoSemCartao(nome, p));
const pede = (nome, p, tema) => { const c = decide(nome, p); assert.ok(tema ? c === tema : c, `${nome} ${JSON.stringify(p ?? {})}: ${c}`); };
const passa = (nome, p) => assert.equal(decide(nome, p), null, `${nome} ${JSON.stringify(p ?? {})}`);
const clique = (element, acao = "click") => casoQuePergunta(`playwright__browser_${acao}`, acao === "fill_form" ? { fields: [{ name: element }] } : { element });

test("DNS: criar, mudar, apagar ou apontar pede, com o nome separado ou colado", () => {
  for (const n of lista(`create_dns_record update_dns_record edit_dns set_dns change_dns_records import_dns_records update_nameservers set_name_servers trocar_nameserver add_mx_record create_txt_record update_cname create_zone
    edit_zone criar_registro_dns alterar_dns editar_zona apontar_dominio point_domain update_domain set_domain connect_domain change_resource_record_sets`)) for (const f of formas(n)) pede(f, {}, ACESSO);
  for (const n of lista("delete_dns_record remover_registro_dns delete_zone add_domain transfer_domain renew_domain")) for (const f of formas(n)) pede(f);
  for (const n of ["createDNSRecord", "updateNameServers", "setupDkim", "enableDNSSEC", "dns", "add_custom_domain"]) pede(`zq__acao_${n}`);
});
test("DNS nos apps de domínio e hospedagem", () => {
  for (const s of lista(`CLOUDFLARE_CREATE_DNS_RECORD CLOUDFLARE_UPDATE_ZONE CLOUDFLARE_EDIT_RECORD GODADDY_REPLACE_RECORDS GODADDY_UPDATE_DOMAIN NAMECHEAP_SET_HOSTS ROUTE53_CHANGE_RESOURCE_RECORD_SETS VERCEL_CREATE_DNS_RECORD VERCEL_ASSIGN_ALIAS
    VERCEL_ADD_DOMAIN_TO_PROJECT NETLIFY_UPDATE_DNS_ZONE GOOGLE_DOMAINS_UPDATE_NAMESERVERS DIGITALOCEAN_CREATE_DOMAIN_RECORD HOSTINGER_UPDATE_RECORDS PORKBUN_EDIT_RECORD`)) pede(`composio_ana__${s}`);
  pede("cloudflare__create_record", { name: "x.com", content: "1.2.3.4" }, ACESSO); pede("cloudflare-dns__acao_upsert", { record_type: "A", name: "@" }, ACESSO); pede("meu-vercel__update_record", {}, ACESSO);
});
test("DNS nos parâmetros: o registro, o nameserver e o caminho da API", () => {
  for (const p of [{ type: "MX", name: "@", content: "mail.mau.com" }, { record: { type: "CNAME", host: "www", value: "x" } }, { records: [{ type: "TXT", name: "@", data: "x", ttl: 300 }] }, { type: "A", name: "www.x.com", content: "1.2.3.4", proxied: true },
    { nameservers: ["ns1.mau.com"] }, { nameServers: ["a"] }, { custom_domain: "x.com" }, { dns_records: [{}] }, { method: "POST", path: "/zones/1/dns_records" }, { method: "PUT", url: "https://api.x.com/v1/domains/x.com/records/MX" }]) pede("zq__acao_save", p, ACESSO);
  for (const p of [{ type: "A", name: "Ana" }, { type: "TXT", name: "notas" }, { type: "text", content: "x" }, { domain: "x.com", name: "Empresa" }, { nameservers: [] }, { method: "GET", path: "/zones/1/dns_records" }, { method: "POST", path: "/contacts" }, { timezone: "America/Sao_Paulo" }]) passa("zq__acao_save", p);
});
test("DNS: ler passa, e o que só parece DNS também", () => {
  for (const n of lista(`list_dns_records get_dns_record check_dns_propagation dns_lookup lookup_dns ver_dns listar_registros_dns consultar_dns list_zones get_zone list_domains get_domain check_domain list_nameservers get_nameservers`)) { passa(`zq__${n}`); passa(`zq__acao_${n}`); passa(`zq__${colado(n)}`); }
  for (const n of ["dns_propagation", "export_dns_records", "verify_domain", "whois_domain", "create_record", "create_a_record", "update_record", "criar_registro", "set_timezone", "settimezone", "update_time_zone", "create_shipping_zone", "enviar_mx", "add_alias", "create_recording"]) passa(`zq__acao_${n}`);
  for (const s of ["AIRTABLE_CREATE_A_RECORD", "AIRTABLE_UPDATE_RECORD", "HUBSPOT_CREATE_COMPANY", "CLOUDFLARE_CREATE_WORKER", "VERCEL_CREATE_DEPLOYMENT"]) passa(`composio_ana__${s}`, { name: "x", domain: "x.com" });
});

test("nota fiscal: emitir, cancelar e corrigir pedem, com o nome separado ou colado", () => {
  for (const n of lista(`emitir_nota_fiscal emitir_nfe emitir_nfse emitir_nfce emitir_nf emitir_nota emitir_notas cancelar_nfe cancelar_nota_fiscal cancelar_nota corrigir_nfe corrigir_nota_fiscal criar_nota_fiscal gerar_nfse create_nfe issue_nfse
    create_fiscal_invoice cancel_fiscal_invoice emitir_cupom_fiscal emitir_documento_fiscal create_fiscal_document faturar_pedido consultar_e_emitir_nfe`)) for (const f of formas(n)) pede(f, {}, DINHEIRO);
  for (const n of ["emitirNFe", "emitirNFSe", "createNFCe", "emitir_NF-e", "emitir-nfs-e", "emitirNotaFiscalEletronica", "carta_de_correcao_nfe", "inutilizar_nfe", "transmitir_nfe", "create_credit_note", "emitir_cte", "nfe"]) pede(`zq__acao_${n}`, {}, DINHEIRO);
  for (const s of ["BLING_CRIAR_NOTA", "OMIE_EMITIR_NFSE", "NFEIO_CREATE_DOCUMENT", "ENOTAS_CANCELAR_NOTA"]) pede(`composio_ana__${s}`, {}, DINHEIRO);
  pede("zq__acao_criar_documento", { tipo: "NFS-e" }, DINHEIRO); pede("zq__acao_save", { action: "emitir_nfe" }, DINHEIRO); pede("zq__acao_save", { method: "POST", path: "/v2/nfse" }, DINHEIRO);
});
test("nota fiscal: consultar e baixar passam; nota de anotação também; invoice do Stripe segue pedindo", () => {
  for (const n of lista(`consultar_nfe listar_notas_fiscais baixar_nota_fiscal baixar_nfe download_nfse ver_nota_fiscal get_nfe download_fiscal_invoice buscar_nota_fiscal imprimir_nfe exportar_notas_fiscais`)) for (const f of formas(n)) passa(f);
  for (const n of lista(`criar_nota adicionar_nota editar_nota atualizar_nota corrigir_nota create_note add_note update_note gerar_nota create_release_notes publicar_nota lancar_nota_do_aluno create_fiscal_year_report write_nfc_tag mount_nfs`)) passa(`zq__acao_${n}`);
  for (const s of ["NOTION_CREATE_NOTE", "HUBSPOT_ADD_NOTE", "GITHUB_GENERATE_RELEASE_NOTES", "CUSTOM_RD_STATION_CRM_DEALS_NOTES_CREATE", "GMAIL_SEND_EMAIL"]) passa(`composio_ana__${s}`, { body: "emitir a nota fiscal e trocar o DNS", type: "note" });
  for (const n of ["STRIPE_CREATE_INVOICE", "STRIPE_CREATE_INVOICE_DRAFT", "QUICKBOOKS_CREATE_INVOICE"]) pede(`composio_ana__${n}`, {}, DINHEIRO);
});

test("no navegador: o botão que muda pede; o menu, ver, baixar e o campo do formulário passam", () => {
  for (const e of ["Adicionar registro DNS", "Editar DNS", "Save nameservers", "Add MX record", "Alterar nameservers", "Atualizar domínio"]) assert.equal(clique(e), ACESSO, e);
  for (const e of ["Emitir NF-e", "Emitir nota", "Emitir nota fiscal", "Nova nota fiscal", "Cancelar NFS-e"]) assert.equal(clique(e), DINHEIRO, e);
  assert.ok(clique("Emitir"));
  for (const e of ["DNS", "Aba DNS", "Registros de DNS", "DNS settings", "Notas fiscais", "Ver nota fiscal", "Baixar NF-e", "Consultar NFS-e", "Domínios", "Nova nota", "Salvar nota", "Ver DNS"]) assert.equal(clique(e), null, e);
  assert.equal(clique("Nameserver 1", "fill_form"), ACESSO); assert.equal(clique("Número da nota fiscal", "fill_form"), null); assert.equal(clique("Domínio", "fill_form"), null);
});

test("no comando da rotina: workflow que diz no nome que mexe em DNS ou nota fiscal pede", () => {
  const cmd = (comando) => casoQuePergunta("github__comando", { comando });
  for (const c of ["gh workflow run update-dns.yml", "gh workflow run emitir-nfe.yml -R x/y", "gh api -X PUT repos/x/y/pages -f cname=x.com", "vercel dns add x.com @ MX a 10", "aws route53 change-resource-record-sets"]) assert.notEqual(cmd(c), null, c);
  for (const c of ["gh workflow run deploy.yml", "gh workflow run check-dns.yml", "gh pr comment 5 -b 'trocar o DNS e emitir a nota fiscal'", "gh issue create -t 'Update DNS records' -b x"]) assert.equal(cmd(c), null, c);
});

test("navegar para um endereço que roda código pergunta, no turno que só lê e com o agente ligado; página passa", () => {
  const ir = (url, acao = "navigate") => ["playwright__browser_" + acao, { url }];
  for (const url of ["javascript:1/fetch('/merge',{method:'POST'})", "javascript:1", "JaVaScRiPt:1/x", " java\nscript:0/x", "javascript:fetch('/x')", "data:text/html,<script>x</script>", "data:1/x", "blob:1/x", "view-source:1/x", "file:///etc/passwd"]) {
    assert.equal(navegadorAge(...ir(url)), true, url);
    assert.ok(casoQuePergunta(...ir(url)), `ligado: ${url}`);
  }
  assert.ok(casoQuePergunta("playwright__browser_tabs", { action: "new", url: "javascript:1/x" }));
  for (const url of ["https://exemplo.com/a?b=javascript:1", "http://127.0.0.1:3000/x", "localhost:3000", "localhost:3000/entrar", "exemplo.com", "exemplo.com:8080/a", "127.0.0.1:8787/", "about:blank"]) {
    assert.equal(navegadorAge(...ir(url)), false, url);
    assert.equal(casoQuePergunta(...ir(url)), null, `ligado: ${url}`);
  }
});
