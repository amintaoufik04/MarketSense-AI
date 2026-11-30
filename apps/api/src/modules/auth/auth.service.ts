import {
  ConflictException,
  BadRequestException,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, compare } from 'bcryptjs';
import { Pool } from 'pg';

type UserRow = {
  id: string;
  fullName: string;
  email: string;
  passwordHash?: string;
  role: 'TRADER' | 'ADMIN';
  createdAt: Date;
  isActive: boolean;
};

@Injectable()
export class AuthService implements OnModuleInit, OnModuleDestroy {
  private readonly db = new Pool({ connectionString: process.env.DATABASE_URL });

  constructor(private readonly jwt: JwtService) {}

  async onModuleInit() {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        full_name VARCHAR(120) NOT NULL,
        email VARCHAR(255) NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role VARCHAR(16) NOT NULL DEFAULT 'TRADER' CHECK (role IN ('TRADER', 'ADMIN')),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
  }

  async onModuleDestroy() {
    await this.db.end();
  }

  async register(input: { fullName: string; email: string; password: string }) {
    const fullName = String(input.fullName ?? '').trim();
    const email = this.normalizeEmail(input.email);
    const password = String(input.password ?? '');
    this.validateRegistration(fullName, email, password);

    const passwordHash = await hash(password, 12);
    try {
      const result = await this.db.query<UserRow>(
        `INSERT INTO users (full_name, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id, full_name AS "fullName", email, role,
                   created_at AS "createdAt", is_active AS "isActive"`,
        [fullName, email, passwordHash],
      );
      return this.createSession(result.rows[0]);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Cette adresse email est déjà utilisée.');
      }
      throw error;
    }
  }

  async login(input: { email: string; password: string }) {
    const email = this.normalizeEmail(input.email);
    const password = String(input.password ?? '');
    const result = await this.db.query<UserRow>(
      `SELECT id, full_name AS "fullName", email, password_hash AS "passwordHash",
              role, created_at AS "createdAt", is_active AS "isActive"
       FROM users WHERE email = $1`,
      [email],
    );
    const user = result.rows[0];
    if (!user || !user.isActive || !(await compare(password, user.passwordHash!))) {
      throw new UnauthorizedException('Email ou mot de passe incorrect.');
    }
    return this.createSession(user);
  }

  async getCurrentUser(id: string) {
    const result = await this.db.query<UserRow>(
      `SELECT id, full_name AS "fullName", email, role,
              created_at AS "createdAt", is_active AS "isActive"
       FROM users WHERE id = $1 AND is_active = TRUE`,
      [id],
    );
    if (!result.rows[0]) throw new UnauthorizedException('Cette session n’est plus valide.');
    return { user: this.publicUser(result.rows[0]) };
  }

  private async createSession(user: UserRow) {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
    });
    return { accessToken, user: this.publicUser(user) };
  }

  private publicUser(user: UserRow) {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    };
  }

  private normalizeEmail(value: string) {
    return String(value ?? '').trim().toLowerCase();
  }

  private validateRegistration(fullName: string, email: string, password: string) {
    if (fullName.length < 2 || fullName.length > 120) {
      throw new BadRequestException('Le nom doit contenir entre 2 et 120 caractères.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Veuillez saisir une adresse email valide.');
    }
    if (password.length < 8 || password.length > 72) {
      throw new BadRequestException('Le mot de passe doit contenir entre 8 et 72 caractères.');
    }
  }
}
