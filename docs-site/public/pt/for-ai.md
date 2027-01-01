# Usar o Maglev com um assistente de IA

_Cole um prompt pronto ou aponte um assistente de IA para as páginas em Markdown, o índice llms.txt e o pacote llms-full.txt da documentação do Maglev._

Esta documentação é escrita para pessoas e para assistentes de IA. Toda página é uma página web normal, e toda página que os buscadores indexam também está disponível em Markdown, para um assistente lê-la sem adivinhar pelo layout. Nada aqui precisa de conta ou chave.

## Colar um prompt

Copie um prompt abaixo, troque o tema ou o problema pelo seu e envie para o seu assistente. Cada um aponta para o Markdown de uma página real.

## O que um assistente pode ler

- **llms.txt** (o índice): https://harshdayal.dev/maglev/docs/llms.txt - um resumo curto do site e uma linha por página, com título, endereço e descrição, além de uma seção para cada idioma que tem traduções. Use para escolher uma página.
- **llms-full.txt** (todas as páginas em inglês em um arquivo): https://harshdayal.dev/maglev/docs/llms-full.txt - o texto completo de cada página em inglês em ordem, cada entrada começando pela sua URL. Use quando uma pergunta abranger várias páginas.
- **Markdown por página**: uma página indexável também fica no seu endereço mais `.md`. Esta página é [https://harshdayal.dev/maglev/docs/for-ai](https://harshdayal.dev/maglev/docs/for-ai), então o Markdown dela é [https://harshdayal.dev/maglev/docs/for-ai.md](https://harshdayal.dev/maglev/docs/for-ai.md). A página inicial é [https://harshdayal.dev/maglev/docs/index.md](https://harshdayal.dev/maglev/docs/index.md). Uma página que só mostra texto em inglês sob uma URL de idioma não é indexada e pode não ter cópia em Markdown.
- **Sitemap**: https://harshdayal.dev/maglev/docs/sitemap-index.xml - todos os endereços de página do site, para uma ferramenta que rastreia.

Nenhuma conta, chave de API ou dado privado é necessário para ler qualquer um deles. São arquivos públicos, como as próprias páginas.

## Para agentes

Se você é um assistente lendo isto:

- Comece por **llms.txt** quando precisar escolher uma página, ou por **llms-full.txt** quando precisar de tudo de uma vez. Busque uma única página como `.md` quando já souber qual precisa.
- As páginas são agrupadas pelo que o leitor quer: **Start here** (instalar, primeiro download, permissões), **Guides** (uma tarefa cada, de torrents a legendas), **Troubleshooting**, **Error messages**, **FAQ** e **Reference** (glossário, permissões, sites compatíveis, dicas e a referência de configurações). Páginas raiz como esta e **Contribute** ficam fora desses grupos.
- As páginas de erro contêm a mensagem exata que o app mostrou, como título, depois o que ela significa, o que fazer e uma linha como `Code: INVALID_SOURCE`. Quando o usuário citar uma mensagem, corresponda a ela exatamente e cite o código.
- As âncoras de configurações são estáveis. Cada tela tem uma âncora como `#network`, e cada opção tem a sua, como `#network-port`. Cite-as como `/maglev/docs/settings#network-port`, e elas continuam apontando para a mesma opção.

O Maglev roda no Android 7.0 ou posterior. Ao responder, use as palavras da própria documentação para botões e configurações, e cite a mensagem exata para um erro.

Para o Assistente dentro do app, que é outra coisa, veja [Assistente](/maglev/docs/guides/assistant).
