---
title: "Contribuir com a documentação"
description: "Como relatar um erro no Maglev Docs, editar uma página Markdown ou MDX, rodar os geradores e o lint de voz e compilar o site da documentação localmente."
sidebar:
  order: 2
---

A documentação do Maglev fica em `docs-site/` no [repositório do Maglev](https://github.com/Kaos599/Maglev). Ela é escrita em Markdown e MDX, compilada com Astro e Starlight e publicada em [harshdayal.dev/maglev/docs](https://harshdayal.dev/maglev/docs).

## Relatar um erro

Abra uma issue no [GitHub](https://github.com/Kaos599/Maglev/issues) com o endereço da página, a frase que está errada e o que você esperava que ela dissesse. Uma captura de tela ajuda. Se você já sabe a correção, pode ir direto para um pull request.

## Editar uma página

Toda página tem um link **Edit page** que a abre no GitHub. Edite o arquivo lá e abra um pull request contra `dev`. Mantenha uma mudança em uma página e um motivo, para facilitar a revisão.

## Não edite páginas geradas

Algumas páginas são geradas e começam com um comentário que indica o script que as escreve. Sua edição seria sobrescrita pelo próximo `npm run gen`. Edite a fonte em vez disso:

- `docs-site/data/settings-notes.yaml` para descrições, padrões e dicas de Settings
- `docs-site/data/error-notes.yaml` para mensagens de erro e o que fazer
- `docs-site/data/sites-extra.yaml` para notas de sites compatíveis

Outras páginas geradas seguem o app: suas configurações, códigos de erro, hosts compatíveis, dicas e notas de lançamento. Quando o app mudar, rode `npm run gen` e faça commit do resultado.

## Voz e estilo

Escreva em português claro e calmo, falando com uma pessoa, no tempo presente. Nomeie botões e configurações exatamente como aparecem, em **negrito**. Mantenha as frases curtas e coloque uma ideia em cada uma. Diga o que aconteceu e o que fazer depois. Sem pontos de exclamação, sem palavras de marketing, sem enchimento e sem jargão como detalhes internos do motor ou hashes brutos em páginas do usuário. Mantenha afirmações legais neutras: o Maglev não hospeda nada, e se um download é legal depende do conteúdo e do seu país.

## Compilar e verificar localmente

Você precisa do Node 22.23.4 ou posterior. Na raiz do repositório:

```bash
cd docs-site
npm ci
npm run gen
npm run lint:voice
npm run build
```

- `npm ci` instala as dependências fixadas.
- `npm run gen` regenera as páginas geradas. Rode de novo depois de mudar um arquivo de notas.
- `npm run lint:voice` verifica as páginas escritas à mão em busca de palavras proibidas e regras de estilo.
- `npm run build` verifica se as páginas geradas estão atualizadas, roda a verificação de voz e depois compila o site e seus links.

`npm run dev` serve o site enquanto você escreve, e `npm run preview` serve a cópia compilada. Se você só mudou texto, `npm run lint:voice` é a verificação rápida.

## Contribuir com o app

Para mudanças de código no próprio Maglev, leia [CONTRIBUTING.md](https://github.com/Kaos599/Maglev/blob/dev/CONTRIBUTING.md) e o handbook público, começando por [handbook/README.md](https://github.com/Kaos599/Maglev/blob/dev/handbook/README.md). Ele cobre a arquitetura, os testes, as máquinas de estado e o que torna um pull request fácil de mesclar.
