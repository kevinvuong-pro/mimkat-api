import {
  HttpException,
  ValidationPipe,
  type ValidationError,
  type INestApplication,
} from '@nestjs/common';

import { ResponseInterceptor } from '@/common/interceptors';
import { RequestContextInterceptor } from '@/common/context/request-context';

export function createAppValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    transformOptions: { enableImplicitConversion: false },
    exceptionFactory: (errors) => {
      const flattenErrors = (
        list: ValidationError[],
        parentPath = '',
      ): { field: string; message: string; constraint: string }[] =>
        list.flatMap((error) => {
          const fieldPath = parentPath ? `${parentPath}.${error.property}` : error.property;
          const own = error.constraints
            ? Object.entries(error.constraints).map(([key, message]) => ({
                message,
                constraint: key,
                field: fieldPath,
              }))
            : [];
          const nested = error.children?.length ? flattenErrors(error.children, fieldPath) : [];
          return [...own, ...nested];
        });

      const formattedErrors = flattenErrors(errors);

      return new HttpException(
        {
          statusCode: 400,
          error: 'Bad Request',
          message: formattedErrors,
        },
        400,
      );
    },
  });
}

export function configureHttpPipeline(app: INestApplication): void {
  app.useGlobalPipes(createAppValidationPipe());
  app.useGlobalInterceptors(new RequestContextInterceptor(), new ResponseInterceptor());
}
