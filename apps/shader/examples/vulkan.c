// Standalone Vulkan 1.1 oracle for examples/map.comp and the toolkit's default example.
// Requires a coherent, host-visible memory type for storage buffers.
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <vulkan/vulkan.h>
#define CHECK(call) do { VkResult rc = (call); if (rc != VK_SUCCESS) { \
    fprintf(stderr, "%s failed (%d)\n", #call, rc); exit(1); } } while (0)
enum { N = 256, BYTES = N*4 };

int main(int argc, char **argv) {
    if (argc != 2) { fprintf(stderr, "usage: verify map.spv\n"); return 2; }
    FILE *f = fopen(argv[1], "rb");
    if (!f || fseek(f, 0, SEEK_END)) return 2;
    long n = ftell(f);
    if (n < 20 || n % 4 || n > 16777216) return 2;
    rewind(f);
    uint32_t *code = malloc(n);
    if (!code || fread(code, 1, n, f) != (size_t)n) return 2;
    fclose(f);

    VkApplicationInfo app = {.sType=VK_STRUCTURE_TYPE_APPLICATION_INFO, .apiVersion=VK_API_VERSION_1_1};
    VkInstance instance;
    CHECK(vkCreateInstance(&(VkInstanceCreateInfo){.sType=VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO,
        .pApplicationInfo=&app}, NULL, &instance));
    uint32_t count = 0;
    CHECK(vkEnumeratePhysicalDevices(instance, &count, NULL));
    VkPhysicalDevice *devices = calloc(count, sizeof(*devices));
    if (!devices || !count) return 1;
    CHECK(vkEnumeratePhysicalDevices(instance, &count, devices));
    VkPhysicalDevice phys = devices[0];
    free(devices);
    VkPhysicalDeviceProperties info;
    vkGetPhysicalDeviceProperties(phys, &info);
    printf("%s\n",info.deviceName);
    if (info.apiVersion < VK_API_VERSION_1_1) return 1;
    vkGetPhysicalDeviceQueueFamilyProperties(phys, &count, NULL);
    VkQueueFamilyProperties *families = calloc(count, sizeof(*families));
    if (!families) return 1;
    vkGetPhysicalDeviceQueueFamilyProperties(phys, &count, families);
    uint32_t q = 0;
    while (q<count && !(families[q].queueFlags & VK_QUEUE_COMPUTE_BIT)) ++q;
    free(families);
    if (q == count) return 1;
    float priority = 1;
    VkDeviceQueueCreateInfo qi = {.sType=VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
        .queueFamilyIndex=q, .queueCount=1, .pQueuePriorities=&priority};
    VkDevice dev;
    CHECK(vkCreateDevice(phys, &(VkDeviceCreateInfo){.sType=VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO,
        .queueCreateInfoCount=1, .pQueueCreateInfos=&qi}, NULL, &dev));
    VkQueue queue;
    vkGetDeviceQueue(dev,q,0,&queue);

    VkPhysicalDeviceMemoryProperties mem;
    vkGetPhysicalDeviceMemoryProperties(phys, &mem);
    VkBuffer buffers[2];
    VkDeviceMemory allocations[2];
    uint32_t *host[2];
    VkDescriptorBufferInfo db[2];
    VkDescriptorSetLayoutBinding bindings[2];
    for (unsigned j=0;j<2;++j) {
        CHECK(vkCreateBuffer(dev, &(VkBufferCreateInfo){.sType=VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO,
            .size=BYTES, .usage=VK_BUFFER_USAGE_STORAGE_BUFFER_BIT}, NULL, &buffers[j]));
        VkMemoryRequirements req;
        vkGetBufferMemoryRequirements(dev,buffers[j],&req);
        VkMemoryPropertyFlags need = VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT;
        uint32_t t = 0;
        while (t<mem.memoryTypeCount && (!(req.memoryTypeBits & (1u<<t)) ||
               (mem.memoryTypes[t].propertyFlags & need) != need)) ++t;
        if (t==mem.memoryTypeCount) { fprintf(stderr,"no coherent memory\n"); return 1; }
        CHECK(vkAllocateMemory(dev, &(VkMemoryAllocateInfo){.sType=VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,
            .allocationSize=req.size, .memoryTypeIndex=t}, NULL, &allocations[j]));
        CHECK(vkBindBufferMemory(dev,buffers[j],allocations[j],0));
        void *mapped;
        CHECK(vkMapMemory(dev,allocations[j],0,BYTES,0,&mapped));
        host[j] = mapped;
        db[j] = (VkDescriptorBufferInfo){buffers[j],0,BYTES};
        bindings[j] = (VkDescriptorSetLayoutBinding){j,VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,1,VK_SHADER_STAGE_COMPUTE_BIT,NULL};
    }
    for (unsigned i=0;i<N;++i) {
        host[0][i]=(i+1)*0x9e3779b9u;
        host[1][i]=0;
    }
    VkDescriptorSetLayout setLayout;
    CHECK(vkCreateDescriptorSetLayout(dev, &(VkDescriptorSetLayoutCreateInfo){
        .sType=VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO, .bindingCount=2, .pBindings=bindings}, NULL, &setLayout));
    VkPipelineLayout layout;
    CHECK(vkCreatePipelineLayout(dev, &(VkPipelineLayoutCreateInfo){.sType=VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO,
        .setLayoutCount=1, .pSetLayouts=&setLayout}, NULL, &layout));
    VkShaderModule shader;
    CHECK(vkCreateShaderModule(dev, &(VkShaderModuleCreateInfo){.sType=VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
        .codeSize=(size_t)n, .pCode=code}, NULL, &shader));
    free(code);
    VkPipeline pipeline;
    CHECK(vkCreateComputePipelines(dev, VK_NULL_HANDLE, 1, &(VkComputePipelineCreateInfo){
        .sType=VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO, .layout=layout,
        .stage={.sType=VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO, .stage=VK_SHADER_STAGE_COMPUTE_BIT,
        .module=shader, .pName="main"}}, NULL, &pipeline));
    VkDescriptorPoolSize size = {VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,2};
    VkDescriptorPool pool;
    CHECK(vkCreateDescriptorPool(dev, &(VkDescriptorPoolCreateInfo){.sType=VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO,
        .maxSets=1, .poolSizeCount=1, .pPoolSizes=&size}, NULL, &pool));
    VkDescriptorSet set;
    CHECK(vkAllocateDescriptorSets(dev, &(VkDescriptorSetAllocateInfo){.sType=VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO,
        .descriptorPool=pool, .descriptorSetCount=1, .pSetLayouts=&setLayout}, &set));
    for (unsigned j=0;j<2;++j)
        vkUpdateDescriptorSets(dev,1,&(VkWriteDescriptorSet){.sType=VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET,
            .dstSet=set, .dstBinding=j, .descriptorCount=1, .descriptorType=VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,
            .pBufferInfo=&db[j]},0,NULL);
    VkCommandPool commands;
    CHECK(vkCreateCommandPool(dev, &(VkCommandPoolCreateInfo){.sType=VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO,
        .queueFamilyIndex=q}, NULL, &commands));
    VkCommandBuffer cb;
    CHECK(vkAllocateCommandBuffers(dev, &(VkCommandBufferAllocateInfo){.sType=VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO,
        .commandPool=commands, .level=VK_COMMAND_BUFFER_LEVEL_PRIMARY, .commandBufferCount=1}, &cb));
    CHECK(vkBeginCommandBuffer(cb,&(VkCommandBufferBeginInfo){.sType=VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO}));
    vkCmdBindPipeline(cb,VK_PIPELINE_BIND_POINT_COMPUTE,pipeline);
    vkCmdBindDescriptorSets(cb,VK_PIPELINE_BIND_POINT_COMPUTE,layout,0,1,&set,0,NULL);
    vkCmdDispatch(cb,N/8,1,1);
    VkMemoryBarrier barrier = {.sType=VK_STRUCTURE_TYPE_MEMORY_BARRIER,
        .srcAccessMask=VK_ACCESS_SHADER_WRITE_BIT, .dstAccessMask=VK_ACCESS_HOST_READ_BIT};
    vkCmdPipelineBarrier(cb,VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT,VK_PIPELINE_STAGE_HOST_BIT,0,1,&barrier,0,NULL,0,NULL);
    CHECK(vkEndCommandBuffer(cb));
    CHECK(vkQueueSubmit(queue,1,&(VkSubmitInfo){.sType=VK_STRUCTURE_TYPE_SUBMIT_INFO,
        .commandBufferCount=1, .pCommandBuffers=&cb},VK_NULL_HANDLE));
    CHECK(vkQueueWaitIdle(queue));
    int fail=0;
    for (unsigned i=0;i<N;i++) {
        uint32_t x=(i+1)*0x9e3779b9u, want=(x*3u+i)^0xa5a5a5a5u;
        if (host[0][i]!=x || host[1][i]!=want) {
            fprintf(stderr,"mismatch at %u, wanted %08x, got %08x\n",i,want,host[1][i]);
            fail=1; break;
        }
    }
    vkDestroyCommandPool(dev,commands,NULL);
    vkDestroyDescriptorPool(dev,pool,NULL);
    vkDestroyPipeline(dev,pipeline,NULL);
    vkDestroyShaderModule(dev,shader,NULL);
    vkDestroyPipelineLayout(dev,layout,NULL);
    vkDestroyDescriptorSetLayout(dev,setLayout,NULL);
    for (unsigned j=0;j<2;++j) {
        vkUnmapMemory(dev,allocations[j]);
        vkDestroyBuffer(dev,buffers[j],NULL);
        vkFreeMemory(dev,allocations[j],NULL);
    }
    vkDestroyDevice(dev,NULL);
    vkDestroyInstance(instance,NULL);
    if (!fail) printf("Vulkan matched %u words\n",N);
    return fail;
}
