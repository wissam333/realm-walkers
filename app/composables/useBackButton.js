// composables/useBackButton.js

const handlerStack = ref([]);

export const useBackButton = () => {
  const pushHandler = (fn) => {
    if (!handlerStack.value.includes(fn)) {
      handlerStack.value.push(fn);
    }
  };

  const popHandler = (fn) => {
    const i = handlerStack.value.lastIndexOf(fn);
    if (i !== -1) handlerStack.value.splice(i, 1);
  };

  return { pushHandler, popHandler, handlerStack };
};
