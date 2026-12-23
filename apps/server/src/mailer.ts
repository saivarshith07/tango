import { createTransport } from 'nodemailer'

export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>
}

/** For local development: codes show up in the terminal. */
export class ConsoleMailer implements Mailer {
  async send(to: string, subject: string) {
    console.log(`\n  Email to ${to}: ${subject}\n`)
  }
}

export class SmtpMailer implements Mailer {
  readonly #transport
  readonly #from: string

  constructor(url: string, from: string) {
    this.#transport = createTransport(url)
    this.#from = from
  }

  async send(to: string, subject: string, text: string) {
    await this.#transport.sendMail({ from: this.#from, to, subject, text })
  }
}
