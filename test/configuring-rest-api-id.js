const APP_ROOT = '..';
const { rejects } = require('node:assert/strict');
const given = require(`${APP_ROOT}/test/steps/given`);
const expect = require('chai').expect;
const { restApiExists, retrieveRestApiId } = require(`${APP_ROOT}/src/restApiId`);
const ApiGatewayCachingSettings = require(`${APP_ROOT}/src/ApiGatewayCachingSettings`);
const ApiGatewayCachingPlugin = require(`${APP_ROOT}/src/apiGatewayCachingPlugin`);

describe('Finding the REST API', () => {
  let result;

  describe('when the REST API ID has been specified in the settings', () => {
    before(async () => {
      let serverless = given
        .a_serverless_instance()
        .withApiGatewayCachingConfig({ restApiId: given.a_rest_api_id() });

      let settings = new ApiGatewayCachingSettings(serverless);

      result = await restApiExists(serverless, settings);
    });

    it('should return that the REST API exists', () => {
      expect(result).to.be.true;
    });
  });

  describe('when the REST API ID has already been defined in serverless configuration', () => {
    before(async () => {
      let serverless = given
        .a_serverless_instance()
        .withProviderRestApiId(given.a_rest_api_id());
      settings = new ApiGatewayCachingSettings(serverless);

      result = await restApiExists(serverless, settings);
    });

    it('should return that the REST API exists', () => {
      expect(result).to.be.true;
    });
  });

  describe('when the CloudFormation stack has already been deployed and it output a RestApiIdForApigCaching', () => {
    let restApiId, serverless, settings;
    before(async () => {
      serverless = given
        .a_serverless_instance();

      settings = new ApiGatewayCachingSettings(serverless);
      restApiId = given.a_rest_api_id_for_deployment(serverless, settings);

      result = await restApiExists(serverless, settings);
    });

    it('should return that the REST API exists', () => {
      expect(result).to.be.true;
    });

    it('should return the value of the REST API id', async () => {
      const retrievedRestApiId = await retrieveRestApiId(serverless, settings);
      expect(retrievedRestApiId).to.equal(restApiId);
    });
  });

  describe('when the REST API has not been defined in serverless configuration', () => {
    describe('and there are HTTP handler functions', () => {
      before(async () => {
        let functionWithHttpEndpoint = given
          .a_serverless_function('get-cat-by-paw-id')
          .withHttpEndpoint('get', '/cat/{pawId}');
        serverless = given
          .a_serverless_instance()
          .withFunction(functionWithHttpEndpoint);
        settings = new ApiGatewayCachingSettings(serverless);

        result = await restApiExists(serverless, settings);
      });

      it('should return that the REST API does exist', () => {
        expect(result).to.be.true;
      });
    });

    describe('and there are no HTTP handler functions', () => {
      before(async () => {
        serverless = given.a_serverless_instance();
        settings = new ApiGatewayCachingSettings(serverless);
        given.the_rest_api_id_is_not_set_for_deployment(serverless, settings);

        result = await restApiExists(serverless, settings);
      });

      it('should return that the REST API does not exist', () => {
        expect(result).to.be.false;
      });
    });
  });

  it('surfaces the CloudFormation error when a deployed REST API ID cannot be looked up', async () => {
    const serverless = given.a_serverless_instance().forStage('dev').withApiGatewayCachingConfig();
    const error = new Error('CloudFormation access denied');
    serverless.providers.aws.request = async () => { throw error; };

    await rejects(retrieveRestApiId(serverless, new ApiGatewayCachingSettings(serverless)), (received) => received === error);
  });

  it('should return that the REST API does not exist when the deployed stack has no outputs', async () => {
    const serverless = given.a_serverless_instance().forStage('dev').withApiGatewayCachingConfig();
    serverless.providers.aws.request = async () => ({ Stacks: [{}] });

    expect(await restApiExists(serverless, new ApiGatewayCachingSettings(serverless))).to.be.false;
  });

  describe('when looking up the deployed stack fails', () => {
    const error = new Error('CloudFormation access denied');
    let serverless, plugin;

    beforeEach(() => {
      serverless = given.a_serverless_instance().forStage('dev').withApiGatewayCachingConfig();
      serverless.providers.aws.request = async () => { throw error; };
      plugin = new ApiGatewayCachingPlugin(serverless, {});
    });

    it('should fail the deployment', async () => {
      await rejects(plugin.hooks['after:deploy:deploy'](), (received) => received === error);
    });

    it('should log the error and carry on packaging', async () => {
      plugin.hooks['before:package:initialize']();

      await plugin.hooks['before:package:finalize']();

      expect(serverless._logMessages).to.deep.equal([
        '[serverless-api-gateway-caching] Could not retrieve stack because: CloudFormation access denied.',
        '[serverless-api-gateway-caching] No REST API found. Caching settings will not be updated.'
      ]);
    });
  });

  it('should not make any AWS requests after deployment when caching is not configured', async () => {
    const serverless = given.a_serverless_instance().forStage('dev');

    await new ApiGatewayCachingPlugin(serverless, {}).hooks['after:deploy:deploy']();

    expect(serverless.getRequestsToAws()).to.be.empty;
  });
});
