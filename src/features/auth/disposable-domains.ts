/**
 * Well-known disposable / temporary inbox services. Not exhaustive: new ones
 * appear every week, so this blocks the common ones and the emailed
 * confirmation code remains the real check. Subdomains are matched too.
 */
export const DISPOSABLE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  "10minutemail.com", "10minutemail.net", "10minemail.com", "20minutemail.com", "33mail.com",
  "anonbox.net", "anonymbox.com", "burnermail.io", "byom.de", "chacuo.net",
  "crazymailing.com", "deadaddress.com", "discard.email", "discardmail.com",
  "disposableemailaddresses.com", "dispostable.com", "dropmail.me", "emailondeck.com", "emailfake.com",
  "emailtemporanea.com", "emailtemporanea.net", "fakeinbox.com", "fakemail.net", "fakemailgenerator.com",
  "getairmail.com", "getnada.com", "guerrillamail.biz", "guerrillamail.com", "guerrillamail.de",
  "guerrillamail.info", "guerrillamail.net", "guerrillamail.org", "guerrillamailblock.com", "grr.la",
  "harakirimail.com", "inboxbear.com", "inboxkitten.com", "incognitomail.org", "jetable.org",
  "linshiyouxiang.net", "mail-temp.com", "mail.tm", "mail7.io",
  "mailcatch.com", "maildrop.cc", "mailforspam.com", "mailinator.com", "mailinator.net",
  "mailinator2.com", "mailnesia.com", "mailnull.com", "mailpoof.com", "mailsac.com",
  "mintemail.com", "moakt.com", "mohmal.com", "mt2015.com", "mytemp.email",
  "mytrashmail.com", "nada.email", "nowmymail.com", "one-time.email", "pokemail.net",
  "proxymail.eu", "rcpt.at", "sharklasers.com", "spam4.me", "spambog.com",
  "spambox.us", "spamgourmet.com", "spamex.com", "spamfree24.org", "spaml.com",
  "temp-mail.io", "temp-mail.org", "tempail.com", "tempinbox.com", "tempmail.com",
  "tempmail.dev", "tempmail.net", "tempmail.plus", "tempmailo.com", "tempr.email",
  "tempmailaddress.com", "throwawaymail.com", "tmail.ws", "tmailor.com", "tmpmail.net",
  "tmpmail.org", "trash-mail.com", "trashmail.com", "trashmail.de", "trashmail.net",
  "trashmail.io", "trbvm.com", "wegwerfmail.de", "wegwerfmail.net", "yopmail.com",
  "yopmail.fr", "yopmail.net", "zetmail.com", "emltmp.com", "minuteinbox.com",
  "fexpost.com", "fexbox.org", "vomoto.com",
]);
