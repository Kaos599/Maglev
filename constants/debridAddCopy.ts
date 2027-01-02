import { debridSettingsCopy } from './debridSettingsCopy.ts';
import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { msg } from '../utils/i18n/messages.ts';

/**
 * Words for the "Download with" choice on Add torrent. Service names come from the one table in utils/debridCopy.ts.
 * Kept apart from the Settings and Transfers words so the three screens can change without touching each other.
 */
const debridAddMessages = defineCopy('debridAdd', {
  debridLabel: msg<{ service: string }>('Debrid · {{service}}'),
  /** The caption under the one-line choice: it follows what is picked. */
  debridCaption: msg<{ service: string }>('Fetched by {{service}}, then saved to your phone'),
  choiceLabel: 'Download with',
  serviceSheetTitle: 'Debrid service',
  chooseService: 'Choose a service',
  checking: msg<{ service: string }>('Checking {{service}}'),
  ready: msg<{ service: string }>('Ready on {{service}}'),
  checkFailed: msg<{ service: string }>("Couldn't check {{service}}"),
  willCheck: msg<{ service: string }>('{{service}} will check whether it has this.'),
  notThereTitle: msg<{ service: string }>('{{service}} doesn\'t have this yet'),
  notThereBody: msg<{ service: string }>('{{service}} can fetch it for you, which uses one of your active downloads there. Or download it directly from people sharing it.'),
  fetchIt: msg<{ service: string }>('Fetch it on {{service}}'),
  sendTo: msg<{ service: string }>('Send to {{service}}'),
  /** The preview's main button once the service has the files. */
  download: 'Download',
  sent: msg<{ service: string }>('Sent to {{service}}.'),
  useMaglev: msg<{ service: string }>('{{service}} doesn\'t have this. Downloading directly.'),
  /** A torrent that goes back to the queue: only a direct download can wait there. */
  queueNeedsDirect: msg<{ direct: string }>('Only a direct download can wait in the queue. Choose {{direct}} above.'),
  sizeUnknown: msg<{ service: string }>('Size unknown until {{service}} has it'),
  fileOnly: msg<{ service: string }>('{{service}} can\'t take a .torrent file yet. Download it directly instead.'),
  sendFailed: msg<{ service: string }>("Couldn't send this to {{service}}."),
  alreadyThere: 'This torrent is already in Transfers.',
  /** The saved default service is signed out: Add torrent waits instead of reading the magnet from peers. */
  signInAgainTitle: msg<{ service: string }>('{{service}} needs you to sign in again'),
  /** Maglev is still asking the service about the saved account. The screen goes on by itself once it answers. */
  checkingAccountTitle: msg<{ service: string }>('Checking your {{service}} account'),
  checkingAccountBody: msg<{ service: string }>('This torrent waits for {{service}} to answer. You can also download it directly.'),
  /** To Settings, where a check the service could not settle can be made again. */
  openAccount: msg<{ service: string }>('Open {{service}} settings'),
  /** The accounts could not be read, so Maglev can't tell whether the default service works. */
  unreadableTitle: msg<{ service: string }>("Couldn't load your {{service}} account"),
  blockedBody: msg<{ service: string }>('Torrents are set to download with {{service}}. Sign in to keep using it, or download this one directly.'),
  signIn: 'Sign in',
} as const);

export const debridAddCopy = {
  ...debridAddMessages,
  directLabel: debridSettingsCopy.directLabel,
  directCaption: debridSettingsCopy.directCaption,
  downloadDirectly: debridSettingsCopy.downloadDirectly,
  debridLabel: (service: string) => debridAddMessages.debridLabel({ service }),
  debridCaption: (service: string) => debridAddMessages.debridCaption({ service }),
  checking: (service: string) => debridAddMessages.checking({ service }),
  ready: (service: string) => debridAddMessages.ready({ service }),
  checkFailed: (service: string) => debridAddMessages.checkFailed({ service }),
  willCheck: (service: string) => debridAddMessages.willCheck({ service }),
  notThereTitle: (service: string) => debridAddMessages.notThereTitle({ service }),
  notThereBody: (service: string) => debridAddMessages.notThereBody({ service }),
  fetchIt: (service: string) => debridAddMessages.fetchIt({ service }),
  sendTo: (service: string) => debridAddMessages.sendTo({ service }),
  sent: (service: string) => debridAddMessages.sent({ service }),
  useMaglev: (service: string) => debridAddMessages.useMaglev({ service }),
  queueNeedsDirect: debridAddMessages.queueNeedsDirect({ direct: debridSettingsCopy.directLabel }),
  sizeUnknown: (service: string) => debridAddMessages.sizeUnknown({ service }),
  fileOnly: (service: string) => debridAddMessages.fileOnly({ service }),
  sendFailed: (service: string) => debridAddMessages.sendFailed({ service }),
  signInAgainTitle: (service: string) => debridAddMessages.signInAgainTitle({ service }),
  checkingAccountTitle: (service: string) => debridAddMessages.checkingAccountTitle({ service }),
  checkingAccountBody: (service: string) => debridAddMessages.checkingAccountBody({ service }),
  openAccount: (service: string) => debridAddMessages.openAccount({ service }),
  unreadableTitle: (service: string) => debridAddMessages.unreadableTitle({ service }),
  blockedBody: (service: string) => debridAddMessages.blockedBody({ service }),
};
