import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { QueryNewsDto } from './dto/query-news.dto';
import { AdminGuard } from './guards/admin.guard';
import { NewsSyncService } from './news-sync.service';
import { NewsService } from './news.service';

type AdminRequest = Request & { user: { sub: string; role?: string } };

@Controller('news')
export class NewsController {
  constructor(
    private readonly news: NewsService,
    private readonly sync: NewsSyncService,
  ) {}

  @Get()
  list(@Query() query: QueryNewsDto) {
    return this.news.list(query);
  }

  @Get('stats/summary')
  stats() {
    return this.news.stats();
  }

  @Get('sync/status')
  syncStatus() {
    return this.sync.getStatus();
  }

  @Get('providers')
  providers() {
    return this.sync.getProviders();
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @Post('sync')
  triggerSync(@Req() request: AdminRequest) {
    return this.sync.runSync('MANUAL', request.user.sub);
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.news.findById(id);
  }
}
