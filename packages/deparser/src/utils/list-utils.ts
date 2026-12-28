export class ListUtils {
  static unwrapList(obj: any): any[] {
    if (obj === undefined || obj === null) {
      return [];
    }
    
    if (obj.List !== undefined) {
      return obj.List.items || [];
    }
    
    if (Array.isArray(obj)) {
      return obj;
    }
    
    return [obj];
  }
}
