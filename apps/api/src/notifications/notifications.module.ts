import { Global, Module } from '@nestjs/common';
import { LogMessageSender, MessageSender } from './message-sender';

@Global()
@Module({
  providers: [{ provide: MessageSender, useClass: LogMessageSender }],
  exports: [MessageSender],
})
export class NotificationsModule {}
