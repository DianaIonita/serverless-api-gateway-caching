'use strict';

const ApiGatewayCachingSettings = require('./ApiGatewayCachingSettings');
const cacheKeyParameters = require('./cacheKeyParameters');
const { updateStageCacheSettings } = require('./stageCache');
const { restApiExists, outputRestApiIdTo } = require('./restApiId');

class ApiGatewayCachingPlugin {
  constructor(serverless, options) {
    this.serverless = serverless;
    this.options = options;

    this.hooks = {
      'before:package:initialize': this.createSettings.bind(this),
      'before:package:finalize': this.updateCloudFormationTemplate.bind(this),
      'after:deploy:deploy': this.updateStage.bind(this),
    };

    this.defineValidationSchema(serverless);
  }

  createSettings() {
    this.settings = new ApiGatewayCachingSettings(this.serverless, this.options);
  }

  async updateCloudFormationTemplate() {
    try {
      this.thereIsARestApi = await restApiExists(this.serverless, this.settings);
    } catch (error) {
      // packaging may run without AWS access, and there is no REST API in the template to configure
      this.serverless.cli.log(`[serverless-api-gateway-caching] Could not retrieve stack because: ${error.message}.`);
      this.thereIsARestApi = false;
    }
    if (!this.thereIsARestApi) {
      this.serverless.cli.log(`[serverless-api-gateway-caching] No REST API found. Caching settings will not be updated.`);
      return;
    }

    outputRestApiIdTo(this.serverless);

    // if caching is not defined or disabled
    if (!this.settings.cachingEnabled) {
      return;
    }

    return cacheKeyParameters.addCacheKeyParametersConfig(this.settings, this.serverless);
  }

  async updateStage() {
    if (!this.settings) {
      this.createSettings()
    }

    // do nothing if caching settings are not defined
    if (this.settings.cachingEnabled == undefined) {
      return;
    }

    // lookup errors are not caught here: swallowing them would let the deploy succeed without caching configured
    this.thereIsARestApi = await restApiExists(this.serverless, this.settings);
    if (!this.thereIsARestApi) {
      this.serverless.cli.log(`[serverless-api-gateway-caching] No REST API found. Caching settings will not be updated.`);
      return;
    }

    return updateStageCacheSettings(this.settings, this.serverless);
  }

  defineValidationSchema() {
    if (!this.serverless.configSchemaHandler
      || !this.serverless.configSchemaHandler.defineCustomProperties
      || !this.serverless.configSchemaHandler.defineFunctionEventProperties) {
      return;
    }

    const customSchema = this.customCachingSchema();
    this.serverless.configSchemaHandler.defineCustomProperties(customSchema);

    const httpSchema = this.httpEventCachingSchema();
    this.serverless.configSchemaHandler.defineFunctionEventProperties('aws', 'http', httpSchema);
  }

  httpEventCachingSchema() {
    return {
      type: 'object',
      properties: {
        caching: {
          type: 'object',
          properties: {
            enabled: { type: 'boolean' },
            ttlInSeconds: { type: 'number' },
            dataEncrypted: { type: 'boolean' },
            perKeyInvalidation: {
              type: 'object',
              properties: {
                requireAuthorization: { type: 'boolean' },
                handleUnauthorizedRequests: {
                  type: 'string',
                  enum: ['Ignore', 'IgnoreWithWarning', 'Fail']
                }
              }
            },
            cacheKeyParameters: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  value: { type: 'string' }
                }
              }
            }
          }
        }
      }
    }
  }

  customCachingSchema() {
    return {
      type: 'object',
      properties: {
        apiGatewayCaching: {
          type: 'object',
          properties: {
            enabled: { type: 'boolean' },
            apiGatewayIsShared: { type: 'boolean' },
            basePath: { type: 'string' },
            restApiId: { type: 'string' },
            clusterSize: { type: 'string' },
            ttlInSeconds: { type: 'number' },
            dataEncrypted: { type: 'boolean' },
            perKeyInvalidation: {
              type: 'object',
              properties: {
                requireAuthorization: { type: 'boolean' },
                handleUnauthorizedRequests: {
                  type: 'string',
                  enum: ['Ignore', 'IgnoreWithWarning', 'Fail']
                }
              }
            },
            additionalEndpoints: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  method: { type: 'string' },
                  path: { type: 'string' },
                  caching: {
                    type: 'object',
                    properties: {
                      enabled: { type: 'boolean' },
                      ttlInSeconds: { type: 'number' },
                      dataEncrypted: { type: 'boolean' },
                      perKeyInvalidation: {
                        type: 'object',
                        properties: {
                          requireAuthorization: { type: 'boolean' },
                          handleUnauthorizedRequests: {
                            type: 'string',
                            enum: ['Ignore', 'IgnoreWithWarning', 'Fail']
                          }
                        }
                      },
                      cacheKeyParameters: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            name: { type: 'string' },
                            value: { type: 'string' }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}

module.exports = ApiGatewayCachingPlugin;
