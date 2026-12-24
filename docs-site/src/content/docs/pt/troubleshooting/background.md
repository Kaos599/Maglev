---
title: "Downloads param em segundo plano"
description: "Mantenha os downloads do Maglev funcionando quando a tela desliga ou você troca de app no Android, incluindo ajustes de bateria e restrições do fabricante."
sidebar:
  order: 3
---

O Maglev roda um serviço em primeiro plano do Android com uma notificação contínua, para que as transferências continuem quando você sai do app ou bloqueia o celular. Se os downloads ainda pausarem ou pararem, faça estas verificações.

## Otimização de bateria

O Android pode pausar apps em segundo plano para economizar energia. Abra **Settings → Apps → Maglev → Battery** do Android e defina como **Unrestricted**. Você também pode reabrir o aviso de bateria da configuração inicial quando ele aparecer.

## Notificação contínua

O Android exige uma notificação visível enquanto uma transferência roda em segundo plano. Se as notificações estiverem bloqueadas, o sistema encerra o Maglev mais cedo. Verifique **Settings → Apps → Maglev → Notifications** do Android e confirme que elas estão permitidas.

## Stop Maglev ou deslizar para fora

Deslizar o Maglev para fora dos recentes **não** para os downloads ativos. Tocar em **Stop Maglev** na notificação encerra o trabalho em segundo plano até você abrir o app de novo.

## Restrições de fabricantes

Alguns fabricantes de Android impõem limites extras de segundo plano além das configurações padrão. Se os downloads ainda morrerem depois de alguns minutos, procure a marca do seu celular em [dontkillmyapp.com](https://dontkillmyapp.com) e siga os passos indicados para o Maglev.
