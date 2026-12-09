import { Controller, Get, Query } from '@nestjs/common';
import { FundamentalAnalysisQueryDto } from './dto/fundamental-analysis-query.dto';
import { LatestFundamentalAnalysesQueryDto } from './dto/latest-analyses-query.dto';
import { FundamentalAnalysisService } from './fundamental-analysis.service';

@Controller('fundamental-analysis')
export class FundamentalAnalysisInsightsController {
  constructor(private readonly analyses: FundamentalAnalysisService) {}

  @Get('stats')
  stats(@Query() query: FundamentalAnalysisQueryDto) {
    return this.analyses.getStats(query);
  }

  @Get('status')
  status() {
    return this.analyses.getPipelineStatus();
  }

  @Get('latest')
  latest(@Query() query: LatestFundamentalAnalysesQueryDto) {
    return this.analyses.listLatest(query);
  }
}
