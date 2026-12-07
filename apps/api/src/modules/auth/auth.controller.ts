import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { AdminGuard } from '../news/guards/admin.guard';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';

type AuthRequest = Request & { user: { sub: string } };

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body() body: { fullName: string; email: string; password: string }) {
    return this.auth.register(body);
  }

  @Post('login')
  login(@Body() body: { email: string; password: string }) {
    return this.auth.login(body);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  currentUser(@Req() request: AuthRequest) {
    return this.auth.getCurrentUser(request.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('me')
  updateProfile(
    @Req() request: AuthRequest,
    @Body() body: { email?: string; currentPassword?: string; newPassword?: string },
  ) {
    return this.auth.updateProfile(request.user.sub, body);
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @Get('users')
  listUsers() {
    return this.auth.listTraders();
  }

  @UseGuards(JwtAuthGuard, AdminGuard)
  @Delete('users/:id')
  deleteUser(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.auth.deleteTrader(id);
  }
}
