import { Injectable, Logger } from '@nestjs/common';

/**
 * Sends a text message to a phone: login codes and reminders. MSG91 / WhatsApp (DLT-approved
 * templates) plug in here once the gym's provider accounts exist.
 */
export abstract class MessageSender {
  abstract send(phone: string, text: string): Promise<void>;
}

/** Development sender: prints messages to the API console. Blocked in production by env checks. */
@Injectable()
export class LogMessageSender extends MessageSender {
  private readonly logger = new Logger('Messages');

  async send(phone: string, text: string): Promise<void> {
    this.logger.log(`To ${phone}: ${text}`);
  }
}
