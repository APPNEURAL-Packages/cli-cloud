export type CloudProvider = "aws" | "gcp" | "azure";
export declare function initCloudInfrastructure(provider: CloudProvider): Promise<void>;
export declare function addCloudEnvironment(env: string): Promise<void>;
export declare function planCloudEnvironment(env: string): Promise<void>;
export declare function deployCloudEnvironment(env: string): Promise<void>;
export declare function destroyCloudEnvironment(env: string): Promise<void>;
//# sourceMappingURL=cloud.service.d.ts.map