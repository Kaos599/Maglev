# Mensagens de erro de debrid

_Resolva mensagens de erro ao enviar torrents pelo TorBox, AllDebrid, Real-Debrid ou Offcloud, incluindo chaves de API, planos expirados e tarefas que falharam._

Mensagens exibidas quando um serviço de debrid para ou recusa um torrent. Toda tarefa parada pode voltar a baixar diretamente. As mensagens usam o TorBox como serviço de exemplo; o seu mostra o próprio nome.

Relacionado: [Serviços de debrid](/maglev/docs/guides/debrid)

## Mensagens

### TorBox signed you out

Entre de novo para continuar.

Code: DEBRID_SIGN_IN

### TorBox wants to confirm this sign-in

Abra o e-mail que o TorBox enviou e tente de novo.

Code: DEBRID_CONFIRM

### TorBox has closed this account

Desconecte-o, ou baixe diretamente.

Code: DEBRID_ACCOUNT_CLOSED

### Your TorBox plan doesn't allow this

Baixe diretamente.

Code: DEBRID_PLAN

### Your TorBox plan can't be used from apps

Baixe diretamente, ou mude para um plano pago do TorBox.

Code: DEBRID_PLAN_NO_APPS

### Too big for your TorBox plan

Este torrent passa do limite de tamanho do seu plano TorBox. Baixe diretamente.

Code: DEBRID_TOO_LARGE

### Your TorBox account is full

Todos os downloads ativos dele estão em uso. Tente de novo quando um terminar.

Code: DEBRID_LIMIT

### You've used today's TorBox download allowance

Tente mais tarde, ou baixe diretamente.

Code: DEBRID_QUOTA

### TorBox isn't answering

O Maglev vai tentar de novo sozinho.

Code: DEBRID_UNAVAILABLE

### TorBox couldn't fetch this torrent

Talvez não haja ninguém compartilhando.

Code: DEBRID_FAILED

### TorBox refused this torrent

Baixe diretamente.

Code: DEBRID_REFUSED

### TorBox doesn't allow this network

Desligue sua VPN ou tente outra rede.

Code: DEBRID_NETWORK_REFUSED

### This torrent is no longer on TorBox

Ele foi removido de lá.

Code: DEBRID_GONE

### This was sent with another TorBox account

Envie de novo com a conta que você usa agora.

Code: DEBRID_OTHER_ACCOUNT

### TorBox had a problem

Algo deu errado. Tente de novo, ou baixe diretamente.

Code: DEBRID_UNKNOWN
