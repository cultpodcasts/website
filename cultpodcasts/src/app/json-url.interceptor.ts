import { Injectable } from '@angular/core';
import { HttpInterceptor, HttpRequest, HttpHandler, HttpEvent, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

@Injectable()
export class JsonUrlInterceptor implements HttpInterceptor {

  private _urlFormat = /^https?\:\/\/.*$/;
  /** Keys that hold writing, not an address: a description or comment that starts with a web address stays text. */
  private _freeTextKey = /(description|name|title|comment|note|reason)s?$/i;

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    return next.handle(req).pipe(map((val: HttpEvent<any>) => {
      if (val instanceof HttpResponse) {
        const body = val.body;
        this.convert(body);
      }
      return val;
    }));
  }

  isUrl(value: any): boolean {
    if (value === null || value === undefined) {
      return false;
    }
    if (typeof value === 'string') {
      if (this._urlFormat.test(value) && typeof (value) === "string") {
        try {
          new URL(value);
          return true;
        } catch (error) {
          return false;
        }
      }
    } return false;
  }

  /** `arrayKey` is the key an array sits under: its elements are judged by it, not by their index. */
  convert(body: any, arrayKey?: string) {
    if (body === null || body === undefined) {
      return body;
    }
    if (typeof body !== 'object') {
      return body;
    }
    for (const key of Object.keys(body)) {
      const value = body[key];
      const fieldKey = Array.isArray(body) ? arrayKey ?? key : key;
      if (!this._freeTextKey.test(fieldKey) && this.isUrl(value)) {
        body[key] = new URL(value);
      } else if (typeof value === 'object') {
        this.convert(value, fieldKey);
      }
    }
  }
}