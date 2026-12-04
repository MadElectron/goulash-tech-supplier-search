import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
type Response = { status(code: number): Response; json(body: unknown): unknown };

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);
  /** Преобразует исключение в единый JSON-ответ API и журналирует внутренние ошибки. */
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'object' && body !== null && 'error' in body)
        return response.status(status).json(body);
      return response.status(status).json({
        error: {
          code: status === 404 ? 'NOT_FOUND' : 'HTTP_ERROR',
          message: exception.message,
          details: [],
        },
      });
    }
    this.logger.error(exception);
    return response.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера', details: [] },
    });
  }
}
