// A porta do Cloudflare Worker (wrangler.jsonc). Os arquivos de publico/ saem direto; o resto cai aqui.
import { criarEntrar } from './entrar.mjs';

export default { fetch: (pedido, env) => criarEntrar({ cliente: env.CLIENTE })(pedido) };
