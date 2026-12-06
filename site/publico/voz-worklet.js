// Captura do microfone fora da thread da tela: junta as amostras em blocos de ~40 ms e manda para a página.
// Roda dentro do AudioWorklet (escopo global próprio), por isso não importa nada.
class CapturaDeVoz extends AudioWorkletProcessor {
  constructor() {
    super();
    // 40 ms na taxa do contexto (16 kHz: 640 amostras).
    this.tamanho = Math.round(sampleRate * 0.04);
    this.bloco = new Float32Array(this.tamanho);
    this.usado = 0;
  }
  process(entradas) {
    const canal = entradas[0]?.[0];
    if (!canal) return true;
    let i = 0;
    while (i < canal.length) {
      const n = Math.min(canal.length - i, this.tamanho - this.usado);
      this.bloco.set(canal.subarray(i, i + n), this.usado);
      this.usado += n; i += n;
      if (this.usado === this.tamanho) {
        const saida = this.bloco;
        this.port.postMessage(saida, [saida.buffer]);
        this.bloco = new Float32Array(this.tamanho);
        this.usado = 0;
      }
    }
    return true;
  }
}
registerProcessor('captura-de-voz', CapturaDeVoz);
