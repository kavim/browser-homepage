# Browser Homepage

Extensão para Firefox que troca a página de nova aba por um dashboard protegido por senha: calendário do Google, tarefas, ponto com estimativa de saída, notas, favoritos, bloco de texto compartilhado entre duas máquinas e envio de arquivos e pastas por P2P.

## Instalação (teste rápido)

1. Abra `about:debugging#/runtime/this-firefox` no Firefox.
2. Clique em **Carregar extensão temporária** e escolha o arquivo `manifest.json`.
3. Abra uma nova aba. Na primeira vez, crie a senha do cofre (mínimo de 10 caracteres).

Extensões temporárias somem ao fechar o Firefox. Para instalação permanente, assine a extensão como "não listada" na Mozilla (AMO), o que não a publica na loja. Use `npx web-ext sign --channel=unlisted` com as chaves da sua conta de desenvolvedor do AMO.

## Google Calendar

1. No [Google Cloud Console](https://console.cloud.google.com/), crie um projeto e ative a **Google Calendar API**.
2. Em Credenciais, crie um **ID do cliente OAuth** do tipo **Aplicativo da Web**.
3. Em "URIs de redirecionamento autorizados", cole a URL mostrada no card do calendário.
4. Copie o Client ID para `config.js` em `GOOGLE_CLIENT_ID`.

## Ponto e estimativa de saída

- Clique em **Entrada** e em **Saída** a cada vez que bater o ponto. Você pode digitar um horário passado no campo de hora.
- O cálculo considera jornada de 8 h e almoço de 70 min (ajustáveis em "Jornada e almoço").
- Exemplos: entrada às 8h → saída estimada 17h10, com almoço sugerido às 12h e volta às 13h10. Entrada às 9h → saída 18h10.
- Depois de registrar a volta do almoço, a saída é recalculada pelo tempo que ainda falta.

## Conectar as duas máquinas

1. Digite a mesma **senha de pareamento** nas duas máquinas (mínimo 8 caracteres).
2. Máquina A: **Gerar código**, copie o texto e leve à máquina B.
3. Máquina B: cole em "Código recebido" e clique em **Responder**. Copie a resposta gerada.
4. Máquina A: cole a resposta em "Código recebido" e clique em **Responder**.
5. Quando aparecer "Conectado", o bloco compartilhado, as notas, o ponto e os arquivos passam a funcionar entre as duas máquinas.

Refaça o pareamento toda vez que a conexão cair ou o navegador for fechado.

## Bloco compartilhado

Escreva no bloco e clique em **Atualizar nas máquinas**. O texto substitui o das outras máquinas conectadas. Se a outra máquina estiver offline, o texto fica salvo aqui e é enviado quando as duas se conectarem. Vence sempre a última atualização.

## Enviar arquivos e pastas

Arraste arquivos para a área de envio ou escolha-os. Para pastas, use "Enviar pasta (ZIP)": a estrutura de pastas é mantida dentro de um ZIP.

## Modelo de segurança

**Protegido:**
- Dados locais criptografados com AES-256-GCM. A chave vem da sua senha via PBKDF2 (600 mil iterações).
- Limite de 5 tentativas erradas a cada 10 minutos na tela de bloqueio.
- Conexão P2P criptografada de ponta a ponta: chave efêmera ECDH P-256 (sigilo a cada conexão), misturada com a senha de pareamento via HKDF. Todas as mensagens e arquivos são cifrados e autenticados com AES-256-GCM. Sem a senha de pareamento, o código interceptado não serve para nada.

**Limites:**
- **Se você esquecer a senha do cofre, os dados não podem ser recuperados.**
- O limite de tentativas é aplicado pela própria extensão. Quem tiver acesso aos arquivos do perfil do Firefox pode copiar o cofre e tentar senhas offline. Use uma senha longa (16 caracteres ou mais).
- A senha de pareamento também pode ser testada offline por quem capturar o handshake. Use uma senha longa e aleatória.
- A rede vê os endereços IP das máquinas e o tamanho aproximado dos arquivos.
- Malware ou acesso administrativo na sua máquina, com a sessão aberta, expõe os dados.
- A extensão ainda não foi testada dentro do Firefox: apenas a sintaxe e a lógica de horários foram verificadas.
