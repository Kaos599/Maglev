---
title: "Permissões e primeira inicialização"
description: "Veja o que as telas de permissão da primeira inicialização pedem no Android, o que acontece se você permitir ou pular cada uma e onde alterá-las depois."
sidebar:
  order: 2
---

Quando você abre o Maglev pela primeira vez, algumas telas curtas configuram notificações, a pasta de downloads, a execução em segundo plano e os dados móveis. Você pode aceitar cada uma ou seguir adiante, e toda escolha pode ser alterada depois.

## Os passos, em ordem

1. **Welcome.** **Get started** passa para o próximo passo. **Skip setup** conclui a configuração de uma vez e mantém as configurações padrão.

2. **Notifications** (apenas Android 13 ou superior). O Maglev pede permissão para avisar quando um download termina e mostrar seu progresso. **Allow** abre o pedido de notificação do Android. **Not now** segue adiante sem isso. No Android 12 ou anterior este passo não aparece, porque essas versões não têm permissão de notificação a pedir.

3. **Download folder.** A tela mostra onde vão os arquivos concluídos, `Download/Maglev` por padrão. **Use this folder** mantém essa pasta. **Choose another…** abre o seletor de pastas do Android. **Skip** mantém a pasta atual. No Android 10 ou anterior, **Use this folder** também pede acesso ao armazenamento, porque salvar em uma pasta pública exige isso. Se você recusar, o passo mostra um aviso e continua aberto. Se a pasta escolhida não puder ser gravada diretamente, o Maglev copia cada arquivo para ela quando o arquivo termina, e a tela informa isso.

4. **Keep running.** O Android pode interromper downloads para economizar bateria. **Allow** abre as configurações de bateria do Android com um pedido para isentar o Maglev, para que os downloads continuem em segundo plano. **Skip** deixa o ajuste como está.

5. **Mobile data.** Escolha **Wi-Fi only** ou **Wi-Fi and mobile data** e toque em **Continue**. **Wi-Fi and mobile data** vem selecionado no início. **Wi-Fi only** faz os downloads esperarem até você estar no Wi-Fi. **Continue** salva a escolha e conclui a configuração.

## Como são as telas

<div class="maglev-shots">
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-01-welcome.webp" alt="Primeira inicialização: Download almost any link, com Get started e Skip setup." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-02-notifications.webp" alt="O passo de notificações: Know when it is done, com Allow e Not now." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-03-folder.webp" alt="O passo da pasta de downloads: Download/Maglev, com Use this folder, Choose another… e Skip." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-04-background.webp" alt="O passo de manter em execução: Keep running, com Allow e Skip." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-05-mobile-data.webp" alt="O passo de dados móveis: Wi-Fi only ou Wi-Fi and mobile data, com Continue." width="540" height="1200" loading="lazy" />
  </figure>
</div>

## Se você tocar em Not now ou Skip

- Notificações: o Maglev não consegue mostrar o progresso dos downloads nem avisos de conclusão, e o Android não mostra a notificação do serviço de download. Os downloads ainda funcionam com o app aberto, mas o Android tem mais chance de interrompê-los em segundo plano.
- Pasta de downloads: o Maglev mantém a pasta que já aparece na tela.
- Manter em execução: nada muda, e o Android pode interromper downloads enquanto o celular está ocioso.
- **Skip setup** na tela Welcome: todos os padrões valem, inclusive downloads por dados móveis.

## Alterar uma escolha depois

- Notificações: no Android, Settings → Apps → Maglev → Notifications.
- Bateria: no Android, Settings → Apps → Maglev → Battery, depois permita uso irrestrito em segundo plano. O nome exato depende da versão do Android.
- Pasta de downloads: no Maglev, Settings → Storage.
- Dados móveis: no Maglev, Settings → Network → Wi-Fi only.
- Acesso ao armazenamento no Android 10 ou anterior: no Android, Settings → Apps → Maglev → Permissions → Storage.
