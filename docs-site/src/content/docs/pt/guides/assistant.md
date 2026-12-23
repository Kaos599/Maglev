---
title: "Usar o Assistente de IA opcional"
description: "Ative o Assistente opcional no Maglev, conecte seu próprio provedor de IA e chave de API, e revise ou confirme cada mudança de configuração que ele sugerir."
sidebar:
  order: 29
---

<div class="maglev-tldr">
  <strong>Resposta rápida:</strong> Ative-o em <strong>Settings → Assistant</strong>, conecte seu próprio provedor e chave, e confirme cada ação que ele propuser.
</div>

O Assistente responde perguntas em palavras simples e pode consultar coisas no Maglev. Ele sugere mudanças, mas nunca faz uma sozinho. É experimental e vem desativado por padrão.

## Ativar

Abra **Settings → Assistant** e ative **Assistant**. Isso adiciona a aba **Assistant**. Desativado, a aba desaparece e nada é enviado a lugar algum.

Na primeira vez que você abre a aba, **Before you start** explica o que é enviado, onde sua chave fica e que as respostas podem estar erradas. Toque em **I understand** para continuar, ou em **Not now** para voltar. **Show the usage notice again** traz o aviso de volta.

## Usar seu próprio provedor

O Maglev não inclui uma chave de IA. Você usa a sua própria de **OpenRouter**, **OpenAI**, **Anthropic (compatible)**, **Groq**, **Gemini (OpenAI-compatible)** ou **Custom (Ollama on your network)** para um servidor na sua própria rede.

Em **Provider** em Settings:

1. Toque em **Sign in with OpenRouter** e cole o código que a página dele mostra, ou toque em **Use another provider or paste a key**.
2. Escolha um provedor, cole sua **API key** e escolha um **Model**. Para um servidor personalizado, digite o **Address** dele, como `http://192.168.1.20:11434/v1`.
3. Toque em **Test model**. O Maglev guarda a chave só depois que o teste passa.

Depois de configurado, o cartão mostra o provedor e o modelo com **Change** e **Remove key**. Os chips de modelo são marcados como **Free** ou **Paid**, e alguns provedores oferecem modelos gratuitos. O Maglev mostra a contagem de tokens, não o custo.

## O que ele pode fazer

- Pesquisar suas fontes e comparar cópias por qualidade, tamanho e quantas pessoas estão compartilhando.
- Ver dentro de um resultado antes de você adicioná-lo e conferir o tamanho dele em relação ao seu espaço livre.
- Verificar seus downloads e explicar por que um deles travou.
- Explicar palavras em nomes de arquivos, como WEB-DL ou x265.
- Deixar uma adição, pausa, escolha de arquivo ou remoção pronta, ou abrir a tela ou configuração de que você precisa.

## Ele pergunta antes

As ações dele chegam como cartões, ou como um plano com várias etapas e um **Confirm**. Um cartão espera até você tocar em Confirm ou dispensá-lo. Nada é adicionado, pausado ou removido sem o seu toque. Uma mensagem pode conter até dois cartões, e só um deles pode apagar algo. Leia o nome, o tamanho e a fonte em cada cartão antes de confirmar.

## O que é enviado

Quando você o usa, suas mensagens, os nomes de torrents, tamanhos e resultados de busca que ele consulta, e os nomes dos seus downloads vão para o provedor que você escolheu. Seus arquivos nunca saem do celular. Sua chave de API fica no armazenamento criptografado do Android e é enviada só para esse provedor. Um backup nunca a inclui.

## Experimental

O Assistente é experimental, e os modelos gratuitos são pequenos. Ele pode interpretar mal uma pergunta, parar cedo, escolher o resultado errado ou escrever detalhes que não são verdadeiros. O Maglev verifica cada ação antes de executá-la, mas confira o texto também.

## Desativar

Desative **Assistant** em Settings, ou toque em **Remove key** para limpar a chave. A aba desaparece, os cartões abertos expiram e nada mais é enviado.
