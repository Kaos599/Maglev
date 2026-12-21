# Instalar o Maglev no Android

_Instale o Maglev no Android 7.0+ em menos de um minuto, escolha o APK certo para seu celular, confira a chave de assinatura e mantenha-o atualizado._

**Resposta rápida:** Baixe Maglev-v1.7-universal.apk (funciona em qualquer celular com Android 7.0+), abra e toque em **Install**. Grátis, de código aberto e sem conta.

## Instalar em 4 passos

1. Abra a [página de download do Maglev](https://harshdayal.dev/maglev#install) ou a [última versão no GitHub](https://github.com/Kaos599/Maglev/releases/latest).
2. Baixe o APK recomendado para o seu celular (a maioria usa `arm64-v8a`; se não tiver certeza, escolha `universal`).
3. Abra o arquivo baixado e toque em **Install**. Se o Android pedir, permita que o navegador ou o gerenciador de arquivos instale apps dessa origem.
4. Abra o **Maglev** e siga as telas da primeira inicialização para permitir notificações e escolher sua pasta de downloads.

## Confie apenas em fontes oficiais

Instale o Maglev apenas de [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) ou [harshdayal.dev/maglev](https://harshdayal.dev/maglev).

O Maglev é um app Android para celulares, tablets, Chromebooks e emuladores, no Android 7.0 ou superior. O app Android é o único Maglev oficial.

## Atualizações

Abra **Settings → Updates → Check for updates** dentro do Maglev para instalar novas versões. O suporte a vídeos (yt-dlp) é atualizado separadamente no Wi-Fi em **Settings → Video sites**.

## Opções avançadas

  ### Qual arquivo APK devo escolher? (downloads menores)

Cada versão no GitHub inclui quatro arquivos. Versão atual: **1.7**.

        Arquivo
        Escolha este para

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### Atualização automática com Obtainium

Se você usa o Obtainium, adicione a URL deste repositório para acompanhar as versões automaticamente:

  ```
https://github.com/Kaos599/Maglev
```

  ### Verifique se o arquivo é genuíno (impressão digital SHA-256)

Todo APK oficial do Maglev é assinado com o mesmo certificado. Sua impressão digital SHA-256 é:

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

Você também pode comparar o hash do arquivo com o SHA256SUMS na página da versão no GitHub, ou executar apksigner verify --print-certs &lt;file.apk&gt;.
