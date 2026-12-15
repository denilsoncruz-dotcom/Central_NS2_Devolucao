#!/usr/bin/env python3
"""Lê a disponibilidade da SEFAZ-MG (NF-e) no Portal Nacional da NF-e e grava sefaz-mg.json.

Uso:
    python sefaz_status.py --out sefaz-mg.json
    python sefaz_status.py --html pagina_salva.html --out /tmp/teste.json   (teste offline)

Só usa a biblioteca padrão do Python. Se a página não puder ser lida ou não tiver o formato
esperado, o script termina com erro e NÃO altera o arquivo de saída (o site passa a mostrar
"sem leitura recente" em vez de um status errado).
"""
import argparse
import datetime as dt
import http.cookiejar
import json
import os
import re
import ssl
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from urllib.request import Request

UF = "MG"
PORTAL = "https://www.nfe.fazenda.gov.br/portal/disponibilidade.aspx"
TENTATIVAS = [
    (PORTAL, None),                                            # HTTPS normal
    (PORTAL, ssl._create_unverified_context()),               # HTTPS sem validar a cadeia (certificado ICP-Brasil; dado público)
    (PORTAL.replace("https://", "http://"), None),            # HTTP
]
if os.environ.get("SEFAZ_URL"):                                # só para testes locais
    TENTATIVAS = [(os.environ["SEFAZ_URL"], None)]
CABECALHOS = {
    "User-Agent": "Mozilla/5.0 (compatible; StatusSefazMG/1.0)",
    "Accept-Language": "pt-BR,pt;q=0.9",
}
# Colunas da tabela "Visão Geral de Disponibilidade dos Serviços" que têm indicador colorido.
# Chave = texto do cabeçalho sem acentos, só letras (o "4" da versão do serviço é descartado).
SERVICOS = {
    "autorizacao": ("autorizacao", "Autorização"),
    "retornoautorizacao": ("retorno-autorizacao", "Retorno Autorização"),
    "inutilizacao": ("inutilizacao", "Inutilização"),
    "consultaprotocolo": ("consulta-protocolo", "Consulta Protocolo"),
    "statusservico": ("status-servico", "Status Serviço"),
    "consultacadastro": ("consulta-cadastro", "Consulta Cadastro"),
    "recepcaoevento": ("recepcao-evento", "Recepção Evento"),
}
COR = (("verde", "verde"), ("amarel", "amarelo"), ("vermelh", "vermelho"))
REAVALIAR_APOS = dt.timedelta(minutes=20)  # regrava mesmo sem mudança, para o site saber que está vivo


def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    return "".join(c for c in s if unicodedata.category(c) != "Mn").lower()


def so_letras(s):
    return re.sub(r"[^a-z]", "", norm(s))


class TabelaParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tabelas, self._pilha, self.texto = [], [], []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "table":
            t = {"linhas": []}
            self.tabelas.append(t)
            self._pilha.append({"t": t, "linha": None, "celula": None})
            return
        if not self._pilha:
            return
        s = self._pilha[-1]
        if tag == "tr":
            s["linha"] = []
            s["t"]["linhas"].append(s["linha"])
            s["celula"] = None
        elif tag in ("td", "th"):
            if s["linha"] is None:
                s["linha"] = []
                s["t"]["linhas"].append(s["linha"])
            s["celula"] = {"texto": "", "imgs": [], "marcas": []}
            s["linha"].append(s["celula"])
        elif s["celula"] is not None:
            if tag == "img":
                s["celula"]["imgs"].append(" ".join([a.get("src", ""), a.get("alt", ""), a.get("title", "")]))
            else:
                s["celula"]["marcas"].append(" ".join([a.get("class", ""), a.get("title", "")]))

    def handle_endtag(self, tag):
        if not self._pilha:
            return
        s = self._pilha[-1]
        if tag == "table":
            self._pilha.pop()
        elif tag in ("td", "th"):
            s["celula"] = None
        elif tag == "tr":
            s["linha"], s["celula"] = None, None

    def handle_data(self, d):
        self.texto.append(d)
        if self._pilha and self._pilha[-1]["celula"] is not None:
            self._pilha[-1]["celula"]["texto"] += d


def cor_da_celula(celula):
    """Devolve 'verde' | 'amarelo' | 'vermelho' | None (célula sem indicador, ex.: '-')."""
    for fonte in (celula["imgs"], celula["marcas"]):
        achadas = {c for txt in fonte for k, c in COR if k in norm(txt)}
        if len(achadas) == 1:
            return achadas.pop()
        if len(achadas) > 1:
            raise ValueError("Célula com mais de uma cor: %r" % (fonte,))
    if celula["imgs"]:
        raise ValueError("Ícone de status não reconhecido: %r" % (celula["imgs"],))
    return None


def interpretar(html):
    p = TabelaParser()
    p.feed(html)
    for tabela in p.tabelas:
        linhas = tabela["linhas"]
        for i, linha in enumerate(linhas):
            if not linha or so_letras(linha[0]["texto"]) != so_letras(UF):
                continue
            cab = next((l for l in reversed(linhas[:i])
                        if sum(so_letras(c["texto"]) in SERVICOS for c in l) >= 4), None)
            if cab is None:
                continue
            if len(cab) != len(linha):
                raise ValueError("Cabeçalho (%d colunas) e linha %s (%d colunas) não combinam." % (len(cab), UF, len(linha)))
            servicos = []
            for titulo, celula in zip(cab, linha):
                chave = so_letras(titulo["texto"])
                if chave in SERVICOS:
                    cor = cor_da_celula(celula)
                    if cor:
                        sid, nome = SERVICOS[chave]
                        servicos.append({"id": sid, "nome": nome, "status": cor})
            if not servicos:
                raise ValueError("A linha %s não trouxe nenhum indicador colorido." % UF)
            texto = " ".join(p.texto)
            m = re.search(r"verifica\w*[^\d]{0,40}(\d{2}/\d{2}/\d{4}\s+\d{1,2}:\d{2}(?::\d{2})?)", norm(texto))
            return servicos, (m.group(1) if m else None)
    raise ValueError("Linha da %s não encontrada na tabela de disponibilidade (o portal mudou de formato?)." % UF)


def geral(servicos):
    estados = {s["status"] for s in servicos}
    if "vermelho" in estados:
        return "vermelho"
    if "amarelo" in estados:
        return "amarelo"
    return "verde"


class SemRedirecionamento(urllib.request.HTTPRedirectHandler):
    """Impede o redirecionamento automático para que possamos seguir (e registrar) cada salto."""
    def redirect_request(self, *args, **kwargs):
        return None


def _decodificar(bruto):
    try:
        return bruto.decode("utf-8")
    except UnicodeDecodeError:
        return bruto.decode("cp1252", errors="replace")


def baixar():
    erros = []
    for url, ctx in TENTATIVAS:
        jar = http.cookiejar.CookieJar()
        handlers = [urllib.request.HTTPCookieProcessor(jar), SemRedirecionamento()]
        if ctx is not None:
            handlers.append(urllib.request.HTTPSHandler(context=ctx))
        opener = urllib.request.build_opener(*handlers)
        atual, saltos = url, []
        try:
            for _ in range(8):
                try:
                    resp = opener.open(Request(atual, headers=CABECALHOS), timeout=20)
                except urllib.error.HTTPError as e:
                    if e.code in (301, 302, 303, 307, 308) and e.headers.get("Location"):
                        destino = urllib.parse.urljoin(atual, e.headers["Location"])
                        saltos.append("%d %s -> %s [cookies: %s]" % (e.code, atual, destino, ",".join(c.name for c in jar) or "nenhum"))
                        atual = destino
                        continue
                    raise
                bruto = resp.read()
                print("Leitura feita via %s%s" % (atual, " (sem validar certificado)" if ctx else ""), file=sys.stderr)
                return _decodificar(bruto)
            raise RuntimeError("redirecionamentos demais")
        except Exception as e:  # noqa: BLE001
            erros.append("%s -> %s%s" % (url, e, (" | saltos: " + " ; ".join(saltos)) if saltos else ""))
    raise RuntimeError("Não foi possível acessar o portal:\n  " + "\n  ".join(erros))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="sefaz-mg.json")
    ap.add_argument("--html", help="usar um HTML salvo em vez de baixar (teste)")
    ap.add_argument("--salvar-html", help="salvar neste arquivo a página baixada do portal (para diagnóstico)")
    a = ap.parse_args()

    html = open(a.html, encoding="utf-8").read() if a.html else baixar()
    if a.salvar_html:
        with open(a.salvar_html, "w", encoding="utf-8") as f:
            f.write(html)
        print("Página do portal salva em", a.salvar_html, file=sys.stderr)
    servicos, ultima = interpretar(html)
    agora = dt.datetime.now(dt.timezone.utc)
    novo = {
        "uf": UF,
        "documento": "NF-e",
        "fonte": "Portal Nacional da NF-e",
        "fonte_url": PORTAL,
        "atualizado_em": agora.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "portal_ultima_verificacao": ultima,
        "geral": geral(servicos),
        "servicos": servicos,
    }

    if os.path.exists(a.out):
        try:
            antigo = json.load(open(a.out, encoding="utf-8"))
            idade = agora - dt.datetime.strptime(antigo["atualizado_em"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
            if antigo.get("geral") == novo["geral"] and antigo.get("servicos") == novo["servicos"] and idade < REAVALIAR_APOS:
                print("Sem mudanças; arquivo mantido.", file=sys.stderr)
                return
        except Exception:  # arquivo antigo ilegível ou sem data: simplesmente regrava
            pass

    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(novo, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("SEFAZ-%s: %s (%d serviços)" % (UF, novo["geral"], len(servicos)), file=sys.stderr)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        print("ERRO:", e, file=sys.stderr)
        sys.exit(1)
