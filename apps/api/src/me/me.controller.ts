import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { CheckInCodeDto, MeasurementDto, MemberHomeDto, ProgramDto } from '@fitflow/shared';
import { MeService } from './me.service';

/** Member app. No @RequirePermissions: MeService allows only the caller's own member record. */
@ApiTags('member app')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get('home')
  home(): Promise<MemberHomeDto> {
    return this.me.home();
  }

  @Get('plans')
  plans(): Promise<{ workout: ProgramDto | null; diet: ProgramDto | null }> {
    return this.me.plans();
  }

  @Get('progress')
  progress(): Promise<MeasurementDto[]> {
    return this.me.progress();
  }

  @Get('check-in-code')
  checkInCode(): Promise<CheckInCodeDto> {
    return this.me.checkInCode();
  }
}
