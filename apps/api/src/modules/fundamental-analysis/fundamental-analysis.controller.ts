import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AdminGuard } from '../news/guards/admin.guard';
import { FundamentalAnalysisService } from './fundamental-analysis.service';

@Controller('news')
export class FundamentalAnalysisController {
  constructor(private readonly analyses: FundamentalAnalysisService) {}

  @UseGuards(JwtAuthGuard, AdminGuard)
  @Post(':id/analyze')
  analyze(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.analyses.analyzeArticle(id);
  }

  @Get(':id/analysis')
  latest(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.analyses.getLatest(id);
  }

  @Get(':id/analysis/status')
  analysisStatus(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.analyses.getArticleStatus(id);
  }

  @Get(':id/analyses')
  history(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.analyses.getHistory(id);
  }
}
